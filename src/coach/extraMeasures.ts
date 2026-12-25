import { healthQueries, type Db } from '@/db';
import { isPartialToday, windowAverage, windowStartMs } from '@/health/dailyStats';
import { DAY_MS, localIsoDate } from '@/lib/dates';
import { EXTRA_METRIC_UNITS, WITHINGS_ONLY_LABELS, type ExtraMetricType } from '@/sources/hkExtra';
import { CUMULATIVE_METRICS, METRIC_UNITS } from '@/sources/model';

import { EXTRA_MEASURES, type CycleInfo, type ExtraMeasure } from './extraMeasuresText';

/**
 * Misure di Apple Salute / Health Connect che non hanno una scheda propria in "Oggi" né un posto
 * nel riassunto principale del coach. Solo aggregati (ultimo valore, medie), solo se presenti.
 */
export {
  EXTRA_MEASURES,
  type CycleInfo,
  type ExtraMeasure,
  type ExtraMeasureType,
} from './extraMeasuresText';

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

export async function loadExtraMeasures(db: Db, now: Date): Promise<ExtraMeasure[]> {
  const to = now.getTime() + 1;
  // Stesse finestre della schermata Oggi: 30 giorni completi prima di oggi + oggi.
  const from30 = windowStartMs(now, 30);
  const today = localIsoDate(now);
  const out: ExtraMeasure[] = [];
  for (const type of EXTRA_MEASURES) {
    const { unit, days } = await healthQueries.dailyMetric(db, type, from30, to);
    const last = days.at(-1);
    if (!last) continue;
    out.push({
      type,
      unit: unit ?? METRIC_UNITS[type],
      daily: CUMULATIVE_METRICS.has(type),
      latest: last.value,
      latestDay: last.day,
      latestPartial: isPartialToday(type, last.day, today),
      avg7: r1(windowAverage(type, days, today, 7).avg),
      avg30: r1(windowAverage(type, days, today, 30).avg),
    });
  }
  const others = await loadOtherHealthMeasures(db, from30, to, today);
  return [...out, ...others, ...(await loadSparseWithings(db, from30, to, others))];
}

/** Misure Withings rare (età vascolare, grasso viscerale, U-Scan…): l'ultimo valore dell'anno. */
const SPARSE_DAYS = 365;

async function loadSparseWithings(
  db: Db,
  from30: number,
  to: number,
  already: ExtraMeasure[],
): Promise<ExtraMeasure[]> {
  const have = new Set(already.map((m) => m.type));
  const types = (Object.keys(WITHINGS_ONLY_LABELS) as ExtraMetricType[]).filter(
    (t) => !have.has(t),
  );
  if (!types.length) return [];
  const rows = await db.getAllAsync<{
    type: ExtraMetricType;
    value: number;
    unit: string | null;
    day: string;
  }>(
    `SELECT m.type, m.value, m.unit, date(m.start_at / 1000, 'unixepoch', 'localtime') AS day
     FROM metrics m
     JOIN (SELECT type, MAX(start_at) AS last FROM metrics
           WHERE type IN (${types.map(() => '?').join(',')}) AND start_at >= ? AND start_at < ?
           GROUP BY type) l ON l.type = m.type AND l.last = m.start_at`,
    [...types, from30 - SPARSE_DAYS * DAY_MS, from30],
  );
  const seen = new Set<string>();
  const out: ExtraMeasure[] = [];
  for (const r of rows) {
    if (seen.has(r.type)) continue;
    seen.add(r.type);
    out.push({
      type: r.type,
      unit: r.unit ?? EXTRA_METRIC_UNITS[r.type],
      daily: false,
      latest: r1(r.value)!,
      latestDay: r.day,
      avg7: null,
      avg30: null,
    });
  }
  return out;
}

const OTHER_TYPES = Object.keys(EXTRA_METRIC_UNITS) as ExtraMetricType[];

/**
 * Il resto di Apple Salute (minuti di esercizio, luce, rumore, sintomi, micronutrienti…): una sola
 * query raggruppata per tipo e giorno, poi solo i tipi con dati negli ultimi 30 giorni.
 */
async function loadOtherHealthMeasures(
  db: Db,
  from: number,
  to: number,
  today: string,
): Promise<ExtraMeasure[]> {
  const rows = await db.getAllAsync<{
    type: ExtraMetricType;
    day: string;
    total: number;
    mean: number;
    unit: string | null;
  }>(
    `SELECT type, date(start_at / 1000, 'unixepoch', 'localtime') AS day, SUM(value) AS total,
       AVG(value) AS mean, MAX(unit) AS unit
     FROM metrics WHERE type IN (${OTHER_TYPES.map(() => '?').join(',')})
       AND start_at >= ? AND start_at < ?
     GROUP BY type, day ORDER BY type, day`,
    [...OTHER_TYPES, from, to],
  );
  const byType = new Map<ExtraMetricType, { day: string; value: number; unit: string | null }[]>();
  for (const r of rows) {
    const daily = CUMULATIVE_METRICS.has(r.type);
    const list = byType.get(r.type) ?? [];
    list.push({ day: r.day, value: daily ? r.total : r.mean, unit: r.unit });
    byType.set(r.type, list);
  }
  const out: ExtraMeasure[] = [];
  for (const [type, days] of byType) {
    const last = days.at(-1)!;
    out.push({
      type,
      unit: last.unit ?? EXTRA_METRIC_UNITS[type],
      daily: CUMULATIVE_METRICS.has(type),
      latest: r1(last.value)!,
      latestDay: last.day,
      latestPartial: isPartialToday(type, last.day, today),
      avg7: r1(windowAverage(type, days, today, 7).avg),
      avg30: r1(windowAverage(type, days, today, 30).avg),
    });
  }
  return out;
}

/** Inizi delle mestruazioni negli ultimi ~6 mesi: un giorno con flusso dopo almeno 3 giorni senza. */
export async function loadCycle(db: Db, now: Date): Promise<CycleInfo | null> {
  const to = now.getTime() + 1;
  const { days } = await healthQueries.dailyMetric(db, 'menstrualFlow', to - 190 * DAY_MS, to);
  const flow = days.filter((d) => d.value > 0).map((d) => d.day);
  const starts: string[] = [];
  for (const day of flow) {
    const prev = starts.at(-1) ?? null;
    const lastFlow = flow[flow.indexOf(day) - 1] ?? null;
    const gap = lastFlow
      ? (new Date(`${day}T12:00:00`).getTime() - new Date(`${lastFlow}T12:00:00`).getTime()) /
        DAY_MS
      : Infinity;
    if (!prev || gap > 3) starts.push(day);
  }
  const lastStart = starts.at(-1);
  if (!lastStart) return null;
  const lengths = starts
    .slice(1)
    .map(
      (s, i) =>
        (new Date(`${s}T12:00:00`).getTime() - new Date(`${starts[i]}T12:00:00`).getTime()) /
        DAY_MS,
    )
    .filter((n) => n >= 15 && n <= 60);
  const a = avg(lengths);
  return { lastStart, avgLength: a == null ? null : Math.round(a) };
}
