import * as healthDataRepository from '@/db/repositories/healthDataRepository';
import type { Db } from '@/db/types';

import { withingsRequest } from './api';
import { isWithingsConnected, WithingsAuthError } from './auth';
import {
  normalizeMeasureGroups,
  normalizeSleepSummaries,
  sleepScoreMetrics,
  WITHINGS_MEASURES_VERSION,
  SOURCE_WITHINGS,
  WITHINGS_MEASTYPES,
  WITHINGS_METRIC_TYPES,
  type WithingsMeasureGroup,
  type WithingsSleepSummary,
} from './normalize';

/**
 * Sincronizzazione Withings: il telefono scarica le misure direttamente da Withings (token nel
 * portachiavi) e le salva nel DB cifrato con source 'withings'. Incrementale con `lastupdate`.
 * Withings chiede di non interrogare più di una volta ogni 10 minuti per utente.
 */
export const WITHINGS_MIN_INTERVAL_MS = 10 * 60_000;
/** Prima importazione: tutto lo storico delle misure (leggero: migliaia di righe in pochi secondi). */
const SLEEP_INITIAL_DAYS = 365;
const DAY_MS = 86_400_000;
const MAX_PAGES = 50;

const SLEEP_FIELDS = [
  'total_sleep_time',
  'total_timeinbed',
  'deepsleepduration',
  'lightsleepduration',
  'remsleepduration',
  'sleep_score',
].join(',');

export interface WithingsSyncReport {
  upserted: number;
  removedDuplicates: number;
}

/** Data locale YYYY-MM-DD (i parametri del sonno sono per giorno). */
const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function syncMeasures(db: Db, now: number): Promise<number> {
  const state = await healthDataRepository.getSyncState(db, SOURCE_WITHINGS, 'measures');
  // Anchor "v2:<updatetime>": con una versione diversa (nuovi tipi di misura) si rilegge tutto.
  const prefix = `v${WITHINGS_MEASURES_VERSION}:`;
  const lastUpdate = state?.anchor?.startsWith(prefix)
    ? Number(state.anchor.slice(prefix.length))
    : null;
  const base: Record<string, string | number> = {
    action: 'getmeas',
    meastypes: WITHINGS_MEASTYPES,
  };
  // Senza lastupdate né date Withings restituisce tutto lo storico.
  if (lastUpdate) base.lastupdate = lastUpdate;

  let written = 0;
  let offset: number | undefined;
  let updatetime: number | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await withingsRequest<{
      updatetime?: number;
      measuregrps?: WithingsMeasureGroup[];
      more?: number;
      offset?: number;
    }>('/measure', offset ? { ...base, offset } : base);
    updatetime ??= body.updatetime;
    written += await healthDataRepository.upsertMetrics(
      db,
      normalizeMeasureGroups(body.measuregrps ?? []),
    );
    if (!body.more || !body.offset) break;
    offset = body.offset;
  }
  await healthDataRepository.setSyncState(db, SOURCE_WITHINGS, 'measures', {
    anchor: `${prefix}${updatetime ?? Math.floor(now / 1000)}`,
    lastSyncedAt: now,
    lastError: null,
  });
  return written;
}

async function syncSleep(db: Db, now: number): Promise<number> {
  const state = await healthDataRepository.getSyncState(db, SOURCE_WITHINGS, 'sleep');
  // Le ultime notti si rileggono sempre: Withings le completa dopo il risveglio.
  const from = state?.lastSyncedAt
    ? state.lastSyncedAt - 3 * DAY_MS
    : now - SLEEP_INITIAL_DAYS * DAY_MS;
  let written = 0;
  let offset: number | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params: Record<string, string | number> = {
      action: 'getsummary',
      startdateymd: ymd(from),
      enddateymd: ymd(now + DAY_MS),
      data_fields: SLEEP_FIELDS,
    };
    if (offset) params.offset = offset;
    const body = await withingsRequest<{
      series?: WithingsSleepSummary[];
      more?: boolean | number;
      offset?: number;
    }>('/v2/sleep', params);
    const series = body.series ?? [];
    written += await healthDataRepository.upsertSleepSessions(db, normalizeSleepSummaries(series));
    written += await healthDataRepository.upsertMetrics(db, sleepScoreMetrics(series));
    if (!body.more || !body.offset) break;
    offset = body.offset;
  }
  await healthDataRepository.setSyncState(db, SOURCE_WITHINGS, 'sleep', {
    lastSyncedAt: now,
    lastError: null,
  });
  return written;
}

/**
 * Le stesse misure arrivate anche da Apple Salute / Health Connect tramite l'app Withings sono
 * doppioni: si tiene la copia diretta (più completa) e si eliminano le altre (±2 minuti, stesso tipo).
 */
export async function removePlatformDuplicates(db: Db): Promise<number> {
  const types = WITHINGS_METRIC_TYPES;
  const res = await db.runAsync(
    `DELETE FROM metrics
     WHERE source IN ('apple_health', 'health_connect')
       AND type IN (${types.map(() => '?').join(', ')})
       AND metadata IS NOT NULL
       AND (lower(json_extract(metadata, '$.origin')) LIKE 'com.withings%'
            OR lower(json_extract(metadata, '$.originName')) LIKE '%withings%'
            OR lower(json_extract(metadata, '$.originName')) LIKE '%health mate%')
       AND EXISTS (
         SELECT 1 FROM metrics w
         WHERE w.source = ? AND w.type = metrics.type AND abs(w.start_at - metrics.start_at) <= 120000
       )`,
    [...types, SOURCE_WITHINGS],
  );
  return res.changes;
}

let running: Promise<WithingsSyncReport | null> | null = null;

/**
 * Sincronizza se Withings è collegato e l'ultima sincronizzazione ha più di 10 minuti
 * (`force` dal pulsante "Sincronizza ora" ignora solo il limite locale, non quello di Withings).
 * Un token revocato propaga WithingsAuthError: l'interfaccia chiede di ricollegare.
 */
export function syncWithings(
  db: Db,
  opts: { force?: boolean; now?: number } = {},
): Promise<WithingsSyncReport | null> {
  if (running) return running;
  running = (async () => {
    if (!(await isWithingsConnected())) return null;
    const now = opts.now ?? Date.now();
    const last = await healthDataRepository.lastSyncAt(db, SOURCE_WITHINGS);
    if (!opts.force && last && now - last < WITHINGS_MIN_INTERVAL_MS) return null;
    try {
      const upserted = (await syncMeasures(db, now)) + (await syncSleep(db, now));
      const removedDuplicates = await removePlatformDuplicates(db);
      return { upserted, removedDuplicates };
    } catch (e) {
      if (!(e instanceof WithingsAuthError)) {
        await healthDataRepository.setSyncState(db, SOURCE_WITHINGS, 'measures', {
          lastError: e instanceof Error ? e.message : String(e),
        });
      }
      throw e;
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/**
 * Scollegando, i dati già importati restano; si azzera solo lo stato della sincronizzazione
 * (un nuovo collegamento, anche con un altro account, riparte da zero).
 */
export async function resetWithingsSync(db: Db): Promise<void> {
  await db.runAsync('DELETE FROM sync_state WHERE source = ?', [SOURCE_WITHINGS]);
}

export async function withingsLastSyncAt(db: Db): Promise<number | null> {
  return healthDataRepository.lastSyncAt(db, SOURCE_WITHINGS);
}
