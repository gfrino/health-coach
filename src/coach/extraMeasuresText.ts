import { EXTRA_LABELS } from '@/sources/hkExtra';
import type { MetricType } from '@/sources/model';

export const EXTRA_MEASURES = [
  'heartRate',
  'vo2max',
  'bodyFat',
  'leanMass',
  'bmi',
  'respiratoryRate',
  'bodyTemperature',
  'restingEnergy',
  'distance',
  'floors',
  'protein',
  'carbs',
  'fat',
  'water',
  'caffeine',
  'mindfulness',
] as const satisfies readonly MetricType[];

export type ExtraMeasureType = (typeof EXTRA_MEASURES)[number];

export interface ExtraMeasure {
  /** Una delle misure qui sopra o una del resto di Apple Salute (sources/hkExtra). */
  type: ExtraMeasureType | MetricType;
  unit: string;
  /** Somma giornaliera (passi, acqua…) invece di un valore misurato (VO2 max, grasso…). */
  daily: boolean;
  latest: number;
  latestDay: string;
  /** L'ultimo valore è il totale di oggi, ancora in corso. */
  latestPartial?: boolean;
  /** Medie dei 7/30 giorni completi prima di oggi, solo sui giorni con dati (dailyStats). */
  avg7: number | null;
  avg30: number | null;
}

export interface CycleInfo {
  /** Primo giorno dell'ultima mestruazione registrata. */
  lastStart: string;
  /** Durata media del ciclo (giorni) se ci sono almeno due inizi. */
  avgLength: number | null;
}

const LABELS: Record<ExtraMeasureType, string> = {
  heartRate: 'Heart rate (daily average)',
  vo2max: 'VO2 max',
  bodyFat: 'Body fat percentage (whole body)',
  leanMass: 'Lean body mass',
  bmi: 'BMI',
  respiratoryRate: 'Respiratory rate',
  bodyTemperature: 'Body temperature',
  restingEnergy: 'Resting energy',
  distance: 'Distance walked/run/cycled',
  floors: 'Floors climbed',
  protein: 'Protein eaten',
  carbs: 'Carbohydrates eaten',
  fat: 'Fat eaten',
  water: 'Water drunk',
  caffeine: 'Caffeine',
  mindfulness: 'Mindfulness',
};

const label = (type: string) =>
  (LABELS as Record<string, string>)[type] ?? EXTRA_LABELS[type] ?? type;

/** Sezione del prompt: una riga per misura presente (anche nel prompt compatto del telefono). */
export function extraMeasuresSection(
  extras: ExtraMeasure[] | undefined,
  cycle: CycleInfo | null | undefined,
): string | null {
  const lines = (extras ?? []).map((m) => {
    const u = m.unit === 'count' ? '' : ` ${m.unit}`;
    if (m.daily) {
      const a7 = m.avg7 != null ? `${m.avg7}${u}/day (7-day avg)` : '7-day avg: no data';
      const a30 = m.avg30 != null ? `30-day avg ${m.avg30}${u}/day` : '30-day avg: no data';
      const today = m.latestPartial ? `, today so far ${m.latest}${u} (partial)` : '';
      return `- ${label(m.type)}: ${a7}, ${a30}${today}`;
    }
    const avg30 = m.avg30 != null && m.avg30 !== m.latest ? `, 30-day avg ${m.avg30}${u}` : '';
    return `- ${label(m.type)}: ${m.latest}${u} (${m.latestDay})${avg30}`;
  });
  if (cycle) {
    lines.push(
      `- Menstrual cycle: last period started ${cycle.lastStart}${cycle.avgLength ? `, average cycle ${cycle.avgLength} days` : ''}`,
    );
  }
  // Il grasso viscerale non esiste in Apple Salute / Health Connect (solo con Withings collegato).
  if (
    (extras ?? []).some((m) => m.type === 'bodyFat') &&
    !(extras ?? []).some((m) => m.type === 'visceralFat')
  )
    lines.push(
      '- (No health app records visceral fat: if asked, say so and answer with the body fat percentage above.)',
    );
  return lines.length ? `OTHER MEASUREMENTS (last 30 days; rare Withings measurements: latest of the past year, with its date)\n${lines.join('\n')}` : null;
}
