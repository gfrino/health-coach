import { healthDataRepository, healthQueries, profileRepository, type Db } from '@/db';
import type { NightSummary, WorkoutRow } from '@/db/repositories/healthDataRepository';
import type { Provenance } from '@/health/provenance';
import { ageFromBirthDate, maxHeartRateForAge, type WorkoutHeartRate } from '@/health/hrZones';
import {
  lastDaysUntil,
  valueOn,
  valuesFor,
  windowAverage,
  windowStartMs,
} from '@/health/dailyStats';
import { DAY_MS, localIsoDate } from '@/lib/dates';
import { SleepStage } from '@/sources/model';
import { stageMinutes } from '@/sources/sleep';

export interface Series {
  /** Valori degli ultimi 7 giorni (null = nessun dato), dal più vecchio a oggi. */
  values: (number | null)[];
  /**
   * Media dei 7 giorni completi prima di oggi, solo sui giorni con dati (per il sonno: le 7
   * notti fino a stanotte). Stessa regola del coach: src/health/dailyStats.ts.
   */
  avg: number | null;
  /** Giorni con dati su cui è calcolata la media. */
  avgDays: number;
}

export interface TodayData {
  hasData: boolean;
  steps: number | null;
  activeEnergy: number | null;
  distance: number | null;
  floors: number | null;
  sleep:
    | (NightSummary & {
        deepMin: number;
        remMin: number;
        lightMin: number;
        awakeMin: number;
        /** Risveglio oggi: è la notte appena finita (altrimenti è quella prima, non ancora arrivata). */
        isLastNight: boolean;
      })
    | null;
  restingHeartRate: { value: number; at: number } | null;
  hrv: { value: number; at: number } | null;
  weight: { value: number; at: number; delta30: number | null } | null;
  oxygenSaturation: { value: number; at: number } | null;
  bloodPressure: { systolic: number; diastolic: number; at: number } | null;
  workouts: (WorkoutRow & { heartRate: WorkoutHeartRate | null })[];
  /** FC massima stimata dall'età (null se manca la data di nascita): base delle zone. */
  hrMax: number | null;
  /** Da dove vengono i numeri delle schede e di quando sono (null = nessun dato). */
  provenance: Record<ProvenanceKey, CardProvenance | null>;
  series: {
    steps: Series;
    sleep: Series;
    restingHeartRate: Series;
    hrv: Series;
    activeEnergy: Series;
  };
}

export type ProvenanceKey =
  'steps' | 'activeEnergy' | 'restingHeartRate' | 'hrv' | 'weight' | 'oxygenSaturation';

export interface CardProvenance {
  sources: Provenance[];
  /** Ora dell'ultimo dato (null se non nota: allora vale l'ora dell'ultima sincronizzazione). */
  lastAt: number | null;
  /** Totale di oggi ancora in corso (passi, calorie). */
  partial: boolean;
}

/** Totali di oggi (parziali) e valori campionati (ultimo campione). */
const PROVENANCE_TYPES: { key: ProvenanceKey; partial: boolean }[] = [
  { key: 'steps', partial: true },
  { key: 'activeEnergy', partial: true },
  { key: 'restingHeartRate', partial: false },
  { key: 'hrv', partial: false },
  { key: 'weight', partial: false },
  { key: 'oxygenSaturation', partial: false },
];

function toSeries(
  type: string,
  days: string[],
  today: string,
  rows: { day: string; value: number }[],
): Series {
  const w = windowAverage(type, rows, today, 7);
  return { values: valuesFor(rows, days), avg: w.avg, avgDays: w.daysWithData };
}

export async function loadToday(db: Db, now = new Date()): Promise<TodayData> {
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const t0 = startToday.getTime();
  const end = now.getTime() + 1;
  // 7 giorni completi prima di oggi (per le medie) + oggi (per il valore di oggi).
  const from7 = windowStartMs(now, 7);
  const today = localIsoDate(now);
  const days = lastDaysUntil(today, 7);

  const [
    steps7,
    energy7,
    distance7,
    floors7,
    rhr7,
    hrv7,
    nights,
    workoutRows,
    rhr,
    hrv,
    weight,
    spo2,
    sys,
    dia,
    hasData,
  ] = await Promise.all([
    healthQueries.dailyMetric(db, 'steps', from7, end),
    healthQueries.dailyMetric(db, 'activeEnergy', from7, end),
    healthQueries.dailyMetric(db, 'distance', t0, end),
    healthQueries.dailyMetric(db, 'floors', t0, end),
    healthQueries.dailyMetric(db, 'restingHeartRate', from7, end),
    healthQueries.dailyMetric(db, 'hrv', from7, end),
    healthDataRepository.nightsBetween(db, from7, end),
    healthDataRepository.workoutsBetween(db, t0 - 6 * DAY_MS, end, 10),
    healthDataRepository.latestMetric(db, 'restingHeartRate'),
    healthDataRepository.latestMetric(db, 'hrv'),
    healthDataRepository.latestMetric(db, 'weight'),
    healthDataRepository.latestMetric(db, 'oxygenSaturation'),
    healthDataRepository.latestMetric(db, 'bloodPressureSystolic'),
    healthDataRepository.latestMetric(db, 'bloodPressureDiastolic'),
    healthDataRepository.hasAnyHealthData(db),
  ]);

  const provenanceEntries = await Promise.all(
    PROVENANCE_TYPES.map(async ({ key, partial }) => {
      const p = await healthDataRepository
        .provenanceOf(db, key, partial ? t0 : null)
        .catch(() => null);
      return [key, p ? { sources: p.provenance, lastAt: p.lastAt, partial } : null] as const;
    }),
  );
  const provenance = Object.fromEntries(provenanceEntries) as TodayData['provenance'];

  const profile = await profileRepository.getProfile(db).catch(() => null);
  const hrMax = maxHeartRateForAge(ageFromBirthDate(profile?.birthDate, now));
  const workouts = await healthDataRepository
    .withHeartRate(db, workoutRows, hrMax)
    .catch(() => workoutRows.map((w) => ({ ...w, heartRate: null })));

  const todayValue = (s: { days: { day: string; value: number }[] }) => valueOn(s.days, today);

  let weightInfo: TodayData['weight'] = null;
  if (weight) {
    const old = await healthQueries.dailyMetric(
      db,
      'weight',
      weight.at - 35 * DAY_MS,
      weight.at - 25 * DAY_MS,
    );
    const ref = old.days.at(0)?.value;
    weightInfo = {
      ...weight,
      delta30: ref != null ? Math.round((weight.value - ref) * 10) / 10 : null,
    };
  }

  const lastNight = nights.filter((n) => n.day === today || n.day === days[5]).at(-1) ?? null;
  const mins = lastNight ? stageMinutes(lastNight.stages) : {};

  return {
    hasData,
    steps: todayValue(steps7),
    activeEnergy: todayValue(energy7),
    distance: todayValue(distance7),
    floors: todayValue(floors7),
    sleep: lastNight
      ? {
          ...lastNight,
          deepMin: mins[SleepStage.Deep] ?? 0,
          remMin: mins[SleepStage.REM] ?? 0,
          lightMin: mins[SleepStage.Light] ?? 0,
          awakeMin: mins[SleepStage.Awake] ?? 0,
          isLastNight: lastNight.day === today,
        }
      : null,
    restingHeartRate: rhr,
    hrv,
    weight: weightInfo,
    oxygenSaturation: spo2,
    bloodPressure:
      sys && dia && Math.abs(sys.at - dia.at) < 60000
        ? { systolic: sys.value, diastolic: dia.value, at: sys.at }
        : null,
    workouts,
    hrMax,
    provenance,
    series: {
      steps: toSeries('steps', days, today, steps7.days),
      activeEnergy: toSeries('activeEnergy', days, today, energy7.days),
      restingHeartRate: toSeries('restingHeartRate', days, today, rhr7.days),
      hrv: toSeries('hrv', days, today, hrv7.days),
      sleep: toSeries(
        'sleep',
        days,
        today,
        nights.map((n) => ({ day: n.day, value: n.asleepMin / 60 })),
      ),
    },
  };
}
