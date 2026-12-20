import type { MetricType, NormalizedMetric, NormalizedSleepSession } from '@/sources/model';

/**
 * Conversione delle risposte Withings nel modello unico del DB. Pura e testabile.
 * Valore reale = value × 10^unit (es. 7500 con unit -2 → 75.00 kg).
 */

export const SOURCE_WITHINGS = 'withings';

/** Codici `meastype` di Withings → metrica di AlbA (unità canonica del modello). */
export const WITHINGS_MEASURES: Readonly<Record<number, { type: MetricType; unit: string }>> = {
  1: { type: 'weight', unit: 'kg' },
  5: { type: 'leanMass', unit: 'kg' },
  6: { type: 'bodyFat', unit: '%' },
  8: { type: 'fatMass', unit: 'kg' },
  9: { type: 'bloodPressureDiastolic', unit: 'mmHg' },
  10: { type: 'bloodPressureSystolic', unit: 'mmHg' },
  11: { type: 'heartRate', unit: 'bpm' },
  54: { type: 'oxygenSaturation', unit: '%' },
  76: { type: 'muscleMass', unit: 'kg' },
  77: { type: 'bodyWaterMass', unit: 'kg' },
  88: { type: 'boneMass', unit: 'kg' },
  91: { type: 'pulseWaveVelocity', unit: 'm/s' },
  123: { type: 'vo2max', unit: 'ml/kg/min' },
  140: { type: 'vascularAge', unit: 'years' },
};

export const WITHINGS_MEASTYPES = Object.keys(WITHINGS_MEASURES).join(',');

/** Metriche che Withings fornisce: le stesse arrivate da Apple Salute / Health Connect sono doppioni. */
export const WITHINGS_METRIC_TYPES: readonly MetricType[] = [
  ...new Set(Object.values(WITHINGS_MEASURES).map((m) => m.type)),
];

export interface WithingsMeasureGroup {
  grpid: number;
  date: number;
  /** 1 = misura reale, 2 = obiettivo impostato dall'utente. */
  category?: number;
  /** Modello del dispositivo (non sempre presente). */
  model?: string;
  measures: { value: number; type: number; unit: number }[];
}

/** "Body Cardio" → "Withings Body Cardio" (nelle card si capisce subito da dove viene). */
export const withingsDeviceName = (model: string) =>
  /^withings\b/i.test(model) ? model : `Withings ${model}`;

const round = (v: number) => Math.round(v * 1000) / 1000;

export function normalizeMeasureGroups(
  groups: readonly WithingsMeasureGroup[],
): NormalizedMetric[] {
  const out: NormalizedMetric[] = [];
  for (const g of groups) {
    if (g.category === 2) continue; // obiettivi, non misure
    const at = g.date * 1000;
    for (const m of g.measures) {
      const def = WITHINGS_MEASURES[m.type];
      if (!def) continue;
      const value = round(m.value * 10 ** m.unit);
      if (!Number.isFinite(value)) continue;
      out.push({
        type: def.type,
        value,
        unit: def.unit,
        startAt: at,
        endAt: at,
        source: SOURCE_WITHINGS,
        sourceId: `${g.grpid}:${m.type}`,
        metadata: g.model
          ? { originName: 'Withings', device: g.model }
          : { originName: 'Withings' },
      });
    }
  }
  return out;
}

export interface WithingsSleepSummary {
  id?: number;
  startdate: number;
  enddate: number;
  data?: {
    total_sleep_time?: number;
    total_timeinbed?: number;
    deepsleepduration?: number;
    lightsleepduration?: number;
    remsleepduration?: number;
    sleep_score?: number;
  };
}

/** Una notte del riepilogo Withings (solo durate: le fasi minuto per minuto non si scaricano). */
export function normalizeSleepSummaries(
  series: readonly WithingsSleepSummary[],
): NormalizedSleepSession[] {
  return series
    .map((s): NormalizedSleepSession | null => {
      const startAt = s.startdate * 1000;
      const endAt = s.enddate * 1000;
      if (!(endAt > startAt)) return null;
      const d = s.data ?? {};
      const stagesSum =
        (d.deepsleepduration ?? 0) + (d.lightsleepduration ?? 0) + (d.remsleepduration ?? 0);
      const asleepS = d.total_sleep_time ?? (stagesSum || null);
      if (!asleepS) return null;
      return {
        startAt,
        endAt,
        inBedS: d.total_timeinbed ?? Math.round((endAt - startAt) / 1000),
        asleepS,
        stages: [],
        source: SOURCE_WITHINGS,
        sourceId: `sleep:${s.startdate}`,
      };
    })
    .filter((s): s is NormalizedSleepSession => s !== null);
}

/** Punteggio del sonno Withings (0–100) come metrica del giorno di risveglio. */
export function sleepScoreMetrics(series: readonly WithingsSleepSummary[]): NormalizedMetric[] {
  return series
    .filter((s) => typeof s.data?.sleep_score === 'number')
    .map((s) => ({
      type: 'sleepScore' as MetricType,
      value: s.data!.sleep_score!,
      unit: 'score',
      startAt: s.startdate * 1000,
      endAt: s.enddate * 1000,
      source: SOURCE_WITHINGS,
      sourceId: `sleepscore:${s.startdate}`,
      metadata: { originName: 'Withings' },
    }));
}
