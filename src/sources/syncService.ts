import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { getDb, healthDataRepository } from '@/db';
import { syncProfileBody } from '@/profile/body';
import { autoCheckPrograms } from '@/programs/autoCheck';
import { runProactiveCheck } from '@/proactive/notifier';
import { useSettingsStore } from '@/store/settingsStore';

import { generateDemoData, SOURCE_DEMO } from './demo/demoData';
import { setTodayTotalsAt } from './freshness';
import {
  askHealthBodyRead,
  healthBodyDiagnostics,
  platformHealthSource,
  readLatestHealthBody,
  requestHealthBodyReadNow,
  requestHealthReadAccess,
} from './platformHealth';
import type { SyncProgress, SyncReport } from './syncTypes';

/**
 * Orchestrazione della sincronizzazione della sorgente di piattaforma:
 * all'apertura dell'app (con limite di frequenza), manuale, in background e prima dei riepiloghi.
 */
/** All'apertura e al ritorno nell'app si sincronizza se l'ultima sync ha più di 2 minuti. */
const MIN_INTERVAL_MS = 2 * 60 * 1000;

interface SyncState {
  syncing: boolean;
  /** Avviata dall'utente (tira per aggiornare / "Sincronizza ora"): solo allora si mostra lo spinner. */
  manual: boolean;
  progress: SyncProgress | null;
  lastSyncAt: number | null;
  lastReport: SyncReport | null;
  error: string | null;
  /** Ultima lettura diretta di peso e altezza dalla sorgente (vedi refreshLatestBody). */
  bodyAt: number | null;
}

export const useSyncStore = create<SyncState>(() => ({
  syncing: false,
  manual: false,
  progress: null,
  lastSyncAt: null,
  lastReport: null,
  error: null,
  bodyAt: null,
}));

let running: Promise<SyncReport | null> | null = null;

/**
 * Se una sincronizzazione non fa progressi per questo tempo la si considera bloccata: si ferma
 * (errore) e la rotellina sparisce. Ogni query a HealthKit ha già il suo limite (60 s); questo è
 * il paracadute finale. Una sync lunga ma che avanza (primo import, molti campioni) non viene
 * interrotta, e i dati scritti restano: la volta dopo riparte da lì.
 */
export const SYNC_STALL_MS = 90 * 1000;

async function compactOldHeartRate(): Promise<void> {
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - healthDataRepository.HEART_RATE_RAW_DAYS);
  const days = await healthDataRepository.compactHeartRate(await getDb(), cutoff.getTime());
  if (__DEV__ && days) console.warn(`[sync] frequenza cardiaca compattata: ${days} giorni`);
}

async function runPlatformSync(
  onProgress: (p: SyncProgress) => void,
  signal: AbortSignal,
): Promise<SyncReport> {
  const db = await getDb();
  /* eslint-disable @typescript-eslint/no-require-imports -- moduli nativi caricati solo sulla loro piattaforma */
  if (Platform.OS === 'ios') {
    const { syncAppleHealth } =
      require('./appleHealth/sync') as typeof import('./appleHealth/sync');
    return syncAppleHealth(db, onProgress, signal);
  }
  const { syncHealthConnect } =
    require('./healthConnect/sync') as typeof import('./healthConnect/sync');
  return syncHealthConnect(db, onProgress);
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/**
 * Avvia una sincronizzazione (una sola alla volta).
 * - `force`: ignora il limite di frequenza;
 * - `minIntervalMs`: limite personalizzato (es. aggiornamenti da HealthKit);
 * - `manual`: richiesta dall'utente, mostra lo spinner;
 * - `background`: task di sistema, aspetta anche i controlli successivi (iOS sospende l'app appena
 *   il task finisce). In primo piano invece la sync finisce appena i dati sono scritti: l'analisi
 *   del mattino del coach (una chiamata all'AI) non deve tenere ferma la rotellina.
 */
export function syncHealthData(
  opts: { force?: boolean; manual?: boolean; minIntervalMs?: number; background?: boolean } = {},
): Promise<SyncReport | null> {
  if (running) {
    if (opts.manual) useSyncStore.setState({ manual: true });
    return running;
  }
  const { settings } = useSettingsStore.getState();
  if (settings.healthSourceConnectedAt === null) return Promise.resolve(null);
  const last = useSyncStore.getState().lastSyncAt;
  const minInterval = opts.minIntervalMs ?? MIN_INTERVAL_MS;
  if (!opts.force && last && Date.now() - last < minInterval) return Promise.resolve(null);

  // Peso e altezza subito, a parte: la sync completa può fermarsi prima di arrivarci.
  void refreshLatestBody();
  const startedAt = Date.now();
  useSyncStore.setState({ syncing: true, manual: !!opts.manual, progress: null, error: null });
  const controller = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectStall: (e: Error) => void = () => undefined;
  const stalled = new Promise<never>((_, reject) => (rejectStall = reject));
  const alive = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort();
      rejectStall(new Error('sync timeout'));
    }, SYNC_STALL_MS);
  };
  alive();
  const work = runPlatformSync((progress) => {
    alive();
    useSyncStore.setState({ progress });
  }, controller.signal);
  running = Promise.race([work, stalled])
    .then(async (report) => {
      // Arrivati i dati veri, i dati di esempio (sviluppo) non devono mescolarsi con loro.
      if (report.upserted > 0) await clearDemoData().catch(() => undefined);
      // Allenamenti e passi appena arrivati: spunta subito le azioni dei programmi che corrispondono.
      await autoCheckPrograms(await getDb()).catch(() => 0);
      // Il profilo prende l'ultima pesata e l'ultima altezza (calorie, coach e profilo coerenti).
      await syncProfileBody(await getDb()).catch(() => false);
      // Dopo le spunte: le schermate che ascoltano lastSyncAt (Programmi) si ricaricano.
      useSyncStore.setState({ lastSyncAt: Date.now(), lastReport: report });
      // Frequenza cardiaca: oltre 30 giorni basta un riassunto per giorno (il DB non cresce senza limite).
      // Resta qui dentro: scrive nel DB e non deve sovrapporsi a un'altra sincronizzazione.
      await compactOldHeartRate().catch(() => undefined);
      if (__DEV__) {
        console.warn(
          `[sync] ${Date.now() - startedAt} ms · ${report.upserted} scritti · ${report.deleted} eliminati · ${report.errors.length} tipi non disponibili`,
        );
      }
      return report;
    })
    .catch((e: unknown) => {
      useSyncStore.setState({ error: e instanceof Error ? e.message : String(e) });
      return null;
    })
    .finally(() => {
      clearTimeout(stallTimer);
      useSyncStore.setState({ syncing: false, manual: false, progress: null });
      running = null;
    });
  const data = running;
  const followUps = data.then(async (report) => {
    if (!report) return report;
    // Dati aggiornati: c'è qualcosa di utile da segnalare? (notifica locale, vedi proactive/)
    await runProactiveCheck(await getDb()).catch(() => null);
    return report;
  });
  return opts.background ? followUps : data;
}

/**
 * Ultima pesata e ultima altezza lette direttamente da Apple Salute / Health Connect, salvate come
 * misure e copiate nel profilo. Veloce (due letture): non dipende dalla sincronizzazione completa,
 * che legge prima la frequenza cardiaca e può interrompersi prima di arrivare al peso.
 */
export async function refreshLatestBody(ask = false): Promise<void> {
  try {
    // Dal profilo (in primo piano): se iOS non ha mai chiesto la lettura del peso, la chiede ora.
    if (ask) await askHealthBodyRead();
    const rows = await readLatestHealthBody();
    if (!rows.length) return;
    const db = await getDb();
    await healthDataRepository.upsertMetrics(db, rows);
    await syncProfileBody(db);
    useSyncStore.setState({ bodyAt: Date.now() });
  } catch {
    // Sorgente non disponibile: resta la sincronizzazione completa.
  }
}

/**
 * Diagnostica del peso (Opzioni → Info): ultima pesata letta ora dalla sorgente, ultima salvata
 * nell'app ed eventuale errore della sincronizzazione del peso.
 */
export async function weightDiagnostics(): Promise<string> {
  const fmt = (v: number, at: number) =>
    `${Math.round(v * 100) / 100} kg · ${new Date(at).toLocaleString()}`;
  let health: string;
  try {
    const w = (await readLatestHealthBody(true)).find((m) => m.type === 'weight');
    health = w ? fmt(w.value, w.endAt) : '—';
  } catch (e) {
    health = `error: ${e instanceof Error ? e.message : String(e)}`;
  }
  const db = await getDb();
  const saved = await db.getFirstAsync<{ value: number; end_at: number; source: string }>(
    "SELECT value, end_at, source FROM metrics WHERE type = 'weight' ORDER BY end_at DESC LIMIT 1",
  );
  const state = await healthDataRepository.getSyncState(
    db,
    platformHealthSource,
    Platform.OS === 'ios' ? 'HKQuantityTypeIdentifierBodyMass' : 'Weight',
  );
  const raw = await healthBodyDiagnostics();
  return [
    `Health: ${health}`,
    `Raw: ${raw}`,
    `App: ${saved ? `${fmt(saved.value, saved.end_at)} (${saved.source})` : '—'}`,
    `Sync: ${state?.lastSyncedAt ? new Date(state.lastSyncedAt).toLocaleString() : '—'}${state?.lastError ? ` · ${state.lastError}` : ''}`,
  ].join('\n');
}

/** Legge l'ora dell'ultima sincronizzazione salvata (dopo un riavvio dell'app). */
export async function loadLastSync(): Promise<void> {
  const db = await getDb();
  const at = await healthDataRepository.lastSyncAt(db, platformHealthSource);
  useSyncStore.setState({ lastSyncAt: at });
}

/** Sincronizza a ogni ritorno in primo piano. Restituisce la funzione per smettere di ascoltare. */
export function startForegroundSync(): () => void {
  void loadLastSync().then(() => syncHealthData());
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') void syncHealthData();
  });
  return () => sub.remove();
}

// ---- Dati di esempio (sviluppo) ----

export async function loadDemoData(): Promise<void> {
  const db = await getDb();
  await healthDataRepository.clearSource(db, SOURCE_DEMO);
  const batch = generateDemoData();
  await healthDataRepository.upsertMetrics(db, batch.metrics);
  await healthDataRepository.upsertWorkouts(db, batch.workouts);
  await healthDataRepository.upsertSleepSessions(db, batch.sleep);
}

export async function clearDemoData(): Promise<void> {
  const db = await getDb();
  await healthDataRepository.clearSource(db, SOURCE_DEMO);
}

let refreshingToday: Promise<void> | null = null;

/**
 * Totali di oggi e di ieri letti subito dalla sorgente (pochi decimi di secondo), senza la
 * sincronizzazione completa: prima di ogni risposta del coach i passi devono essere quelli veri.
 * Su iOS si rilegge anche il sonno, così la mattina il coach vede la notte appena finita.
 */
export function refreshTodayTotals(): Promise<void> {
  const { settings } = useSettingsStore.getState();
  if (settings.healthSourceConnectedAt === null) return Promise.resolve();
  if (refreshingToday) return refreshingToday;
  refreshingToday = (async () => {
    const db = await getDb();
    /* eslint-disable @typescript-eslint/no-require-imports -- moduli nativi caricati solo sulla loro piattaforma */
    if (Platform.OS === 'ios') {
      const { refreshTodayAppleHealth, syncAppleHealthSleep } =
        require('./appleHealth/sync') as typeof import('./appleHealth/sync');
      await refreshTodayAppleHealth(db);
      // Anche la notte appena finita (query veloce), se non c'è già una sincronizzazione che la legge.
      if (!running) await syncAppleHealthSleep(db).catch(() => undefined);
    } else {
      const { refreshTodayHealthConnect } =
        require('./healthConnect/sync') as typeof import('./healthConnect/sync');
      await refreshTodayHealthConnect(db);
    }
    /* eslint-enable @typescript-eslint/no-require-imports */
    setTodayTotalsAt(Date.now());
  })()
    .catch(() => undefined)
    .finally(() => {
      refreshingToday = null;
    });
  return refreshingToday;
}

/** Diagnostica (Opzioni → Info): chiede la lettura del peso, rilegge e restituisce lo stato. */
export async function requestWeightAccess(): Promise<string> {
  const res = await requestHealthBodyReadNow();
  // Anche la richiesta completa (tutti i tipi): se fallisce, qui si vede l'errore.
  const all = await requestHealthReadAccess()
    .then((r) => `all: ${String(r.completed)}`)
    .catch((e: unknown) =>
      `all error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200),
    );
  await refreshLatestBody();
  return `${res} · ${all}\n${await weightDiagnostics()}`;
}
