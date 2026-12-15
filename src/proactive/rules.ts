import type { Proactivity } from '@/config/settingsSchema';

/**
 * Regole delle notifiche proattive: funzioni pure (testabili), calcolate sul telefono dopo
 * ogni sincronizzazione. Nessun dato esce dal dispositivo.
 *
 * Niente più orari fissi: ogni notifica nasce da un CAMBIAMENTO nei dati (notte appena
 * sincronizzata, recupero peggiorato, obiettivo del giorno indietro o raggiunto, allenamento
 * appena finito, nuova pesata, dati che non arrivano più). Il budget giornaliero
 * (`maxNotificationsPerDay`) e la distanza minima tra due notifiche evitano di disturbare.
 */

export type NotificationKind =
  | 'morning'
  | 'sleepDebt'
  | 'recovery'
  | 'activity'
  | 'stepsWin'
  | 'water'
  | 'protein'
  | 'workout'
  | 'weight'
  | 'dataGap'
  | 'weekly';

export interface ProactiveInput {
  now: Date;
  /** YYYY-MM-DD locale di oggi. */
  today: string;
  /** Notti degli ultimi 30 giorni (una per giorno di risveglio), dalla più vecchia. */
  nights: { day: string; asleepMin: number; endAt: number }[];
  stepsToday: number | null;
  /** Media dei passi dei 7 giorni completi precedenti. */
  steps7: number | null;
  /** Media dei passi dei 7 giorni prima ancora (per il riepilogo settimanale). */
  stepsPrev7: number | null;
  rhr7: number | null;
  rhr30: number | null;
  hrv7: number | null;
  hrv30: number | null;
  /** Giorni con valori di frequenza a riposo / HRV negli ultimi 30 (serve una base solida). */
  baselineDays: number;
  /** Acqua bevuta oggi (ml) e obiettivo; `waterTracked` = l'utente la registra (ultimi 7 giorni). */
  waterToday?: number | null;
  waterTarget?: number | null;
  waterTracked?: boolean;
  /** Diario alimentare di oggi (voci e proteine) e obiettivo di proteine calcolato dall'app. */
  foodToday?: { count: number; protein: number } | null;
  proteinTarget?: number | null;
  /** Ultimo allenamento (fine = startAt + durata). */
  lastWorkout?: { startAt: number; durationMin: number | null; activityType: string } | null;
  /** C'è una pesata di oggi e un peso obiettivo nel profilo. */
  weighedToday?: boolean;
  hasWeightGoal?: boolean;
  /** Momento dell'ultimo dato di salute ricevuto (passi, notte…), per capire se mancano dati. */
  lastDataAt?: number | null;
  prefs: Proactivity;
  sent: { id: string; kind: string; sentAt: number }[];
}

export interface NotificationCandidate {
  id: string;
  kind: NotificationKind;
  /** 3 = importante (salute), 2 = momento chiave della giornata, 1 = spinta verso un obiettivo. */
  priority: number;
  /** Parametri per i testi tradotti (proactive.<kind>.title/body/ask). */
  params: Record<string, string | number>;
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Distanza minima tra due notifiche; gli avvisi importanti (priorità 3) aspettano solo 1 ora. */
export const MIN_GAP_MS = 3 * HOUR;
export const URGENT_GAP_MS = 1 * HOUR;
/** Con un solo posto rimasto, prima di quest'ora lo si tiene per qualcosa di importante. */
export const RESERVE_UNTIL_HOUR = 18;

export const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const parseTime = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Ore di silenzio, anche a cavallo della mezzanotte (es. 22:00–07:30). */
export function inQuietHours(now: Date, start: string, end: string): boolean {
  const t = minutesOfDay(now);
  const s = parseTime(start);
  const e = parseTime(end);
  return s <= e ? t >= s && t < e : t >= s || t < e;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export const hm = (min: number) => {
  const m = Math.round(min);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

/** Settimana ISO (per non ripetere il riepilogo settimanale). */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / DAY + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

const sentRecently = (input: ProactiveInput, kind: NotificationKind, withinMs: number) =>
  input.sent.some((s) => s.kind === kind && input.now.getTime() - s.sentAt < withinMs);

/** Quota dei passi abituali che di solito si è già fatta a quest'ora (07:00 → 21:00, lineare). */
export function expectedStepsShare(t: number): number {
  return Math.min(1, Math.max(0, (t - 7 * 60) / (14 * 60)));
}

export function evaluateNotifications(input: ProactiveInput): NotificationCandidate[] {
  const { now, today, prefs } = input;
  if (prefs.mode !== 'proactive') return [];
  const out: NotificationCandidate[] = [];
  const t = minutesOfDay(now);
  const nowMs = now.getTime();
  const nights = input.nights;
  const lastNight = nights.at(-1);
  const avg30 = avg(nights.map((n) => n.asleepMin));

  // Notte appena sincronizzata: com'è andata (dopo il risveglio, entro 3 ore e prima di mezzogiorno).
  if (
    lastNight &&
    lastNight.day === today &&
    nowMs >= lastNight.endAt + 20 * MIN &&
    nowMs <= lastNight.endAt + 3 * HOUR &&
    now.getHours() < 12
  ) {
    const diff = avg30 != null && nights.length >= 7 ? Math.round(lastNight.asleepMin - avg30) : 0;
    out.push({
      id: `morning:${today}`,
      kind: 'morning',
      priority: 2,
      params: {
        duration: hm(lastNight.asleepMin),
        variant: Math.abs(diff) < 20 ? 'usual' : diff > 0 ? 'more' : 'less',
        diff: hm(Math.abs(diff)),
      },
    });
  }

  // Debito di sonno: almeno 3 delle ultime 5 notti sotto le 6 ore.
  const last5 = nights.slice(-5);
  const short = last5.filter((n) => n.asleepMin < 360).length;
  if (last5.length >= 3 && short >= 3 && !sentRecently(input, 'sleepDebt', 3 * DAY)) {
    out.push({
      id: `sleepDebt:${today}`,
      kind: 'sleepDebt',
      priority: 3,
      params: { count: short, total: last5.length },
    });
  }

  // Recupero: frequenza a riposo in salita o HRV in calo rispetto alla propria media.
  if (input.baselineDays >= 14 && !sentRecently(input, 'recovery', 3 * DAY)) {
    const rhrUp =
      input.rhr7 != null && input.rhr30 != null ? Math.round(input.rhr7 - input.rhr30) : 0;
    const hrvDown =
      input.hrv7 != null && input.hrv30 != null && input.hrv30 > 0
        ? Math.round(((input.hrv30 - input.hrv7) / input.hrv30) * 100)
        : 0;
    if (rhrUp >= 3 || hrvDown >= 15) {
      out.push({
        id: `recovery:${today}`,
        kind: 'recovery',
        priority: 3,
        params: {
          variant: rhrUp >= 3 && hrvDown >= 15 ? 'both' : rhrUp >= 3 ? 'rhr' : 'hrv',
          rhrUp,
          hrvDown,
        },
      });
    }
  }

  // Passi: molto indietro rispetto al proprio ritmo (14:00–19:30) oppure giornata da record.
  if (input.stepsToday != null && input.steps7 != null && input.steps7 >= 3000) {
    const expected = input.steps7 * expectedStepsShare(t);
    if (t >= 14 * 60 && t < 19 * 60 + 30 && input.stepsToday < expected * 0.6) {
      out.push({
        id: `activity:${today}`,
        kind: 'activity',
        priority: 1,
        params: { steps: Math.round(input.stepsToday), usual: Math.round(input.steps7) },
      });
    }
    if (
      t >= 12 * 60 &&
      input.stepsToday >= Math.max(input.steps7 * 1.3, 8000) &&
      !sentRecently(input, 'stepsWin', 3 * DAY)
    ) {
      out.push({
        id: `stepsWin:${today}`,
        kind: 'stepsWin',
        priority: 1,
        params: { steps: Math.round(input.stepsToday), usual: Math.round(input.steps7) },
      });
    }
  }

  // Acqua: solo per chi la registra, se a metà pomeriggio è sotto il 40% dell'obiettivo.
  if (
    input.waterTracked &&
    input.waterTarget &&
    input.waterToday != null &&
    t >= 14 * 60 &&
    t < 19 * 60 &&
    input.waterToday < input.waterTarget * 0.4
  ) {
    out.push({
      id: `water:${today}`,
      kind: 'water',
      priority: 1,
      params: { ml: Math.round(input.waterToday), target: Math.round(input.waterTarget) },
    });
  }

  // Proteine: diario compilato, prima di cena ancora lontano dall'obiettivo.
  if (
    input.foodToday &&
    input.foodToday.count >= 2 &&
    input.proteinTarget &&
    t >= 17 * 60 &&
    t < 20 * 60 + 30 &&
    input.foodToday.protein < input.proteinTarget * 0.6
  ) {
    out.push({
      id: `protein:${today}`,
      kind: 'protein',
      priority: 1,
      params: {
        grams: Math.round(input.foodToday.protein),
        missing: Math.round(input.proteinTarget - input.foodToday.protein),
      },
    });
  }

  // Allenamento appena finito (ultime 3 ore, almeno 15 minuti): recupero e cosa mangiare.
  const w = input.lastWorkout;
  if (w && (w.durationMin ?? 0) >= 15) {
    const end = w.startAt + (w.durationMin ?? 0) * MIN;
    if (nowMs >= end && nowMs - end < 3 * HOUR) {
      out.push({
        id: `workout:${w.startAt}`,
        kind: 'workout',
        priority: 1,
        params: { minutes: w.durationMin ?? 0, activity: w.activityType },
      });
    }
  }

  // Nuova pesata con un peso obiettivo: andamento (al massimo ogni 3 giorni).
  if (input.weighedToday && input.hasWeightGoal && !sentRecently(input, 'weight', 3 * DAY)) {
    out.push({ id: `weight:${today}`, kind: 'weight', priority: 1, params: {} });
  }

  // Dati fermi da più di 2 giorni (orologio non indossato, sincronizzazione bloccata).
  if (
    input.lastDataAt != null &&
    nowMs - input.lastDataAt > 2 * DAY &&
    t >= 10 * 60 &&
    t < 20 * 60 &&
    !sentRecently(input, 'dataGap', 4 * DAY)
  ) {
    out.push({
      id: `dataGap:${today}`,
      kind: 'dataGap',
      priority: 1,
      params: { days: Math.floor((nowMs - input.lastDataAt) / DAY) },
    });
  }

  // Domenica dal tardo pomeriggio: lettura della settimana.
  if (prefs.reports.weekly && now.getDay() === 0 && t >= 17 * 60) {
    const week = nights.filter((n) => nowMs - n.endAt < 7 * DAY);
    const sleep7 = avg(week.map((n) => n.asleepMin));
    out.push({
      id: `weekly:${isoWeek(now)}`,
      kind: 'weekly',
      priority: 2,
      params: {
        sleep: sleep7 != null ? hm(sleep7) : '',
        steps: input.steps7 != null ? Math.round(input.steps7) : 0,
        trend:
          input.steps7 != null && input.stepsPrev7 != null && input.stepsPrev7 > 0
            ? Math.round(((input.steps7 - input.stepsPrev7) / input.stepsPrev7) * 100)
            : 0,
      },
    });
  }

  return out;
}

/** Notifiche inviate oggi (dalla mezzanotte locale). */
export function sentTodayCount(input: Pick<ProactiveInput, 'now' | 'sent'>): number {
  const start = new Date(input.now);
  start.setHours(0, 0, 0, 0);
  return input.sent.filter((s) => s.sentAt >= start.getTime()).length;
}

/**
 * Tra i candidati, al massimo UNO per controllo: il più importante non ancora inviato, nel
 * rispetto di ore di silenzio, budget giornaliero, distanza minima e posto di riserva.
 * `exclude`: id già scartati oggi (es. l'AI ha detto che non vale la pena).
 */
export function pickNotification(
  input: ProactiveInput,
  exclude: ReadonlySet<string> = new Set(),
): NotificationCandidate | null {
  const { now, prefs, sent } = input;
  if (inQuietHours(now, prefs.quietHoursStart, prefs.quietHoursEnd)) return null;
  const left = prefs.maxNotificationsPerDay - sentTodayCount(input);
  if (left <= 0) return null;
  const sinceLast = now.getTime() - Math.max(0, ...sent.map((s) => s.sentAt));
  const ids = new Set(sent.map((s) => s.id));
  const fresh = evaluateNotifications(input)
    .filter((c) => !ids.has(c.id) && !exclude.has(c.id))
    .filter((c) => sinceLast >= (c.priority >= 3 ? URGENT_GAP_MS : MIN_GAP_MS))
    // L'ultimo posto della giornata resta per un avviso importante, salvo di sera.
    .filter((c) => left > 1 || c.priority >= 2 || now.getHours() >= RESERVE_UNTIL_HOUR)
    .sort((a, b) => b.priority - a.priority);
  return fresh[0] ?? null;
}
