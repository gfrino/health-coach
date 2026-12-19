import { healthDataRepository, healthQueries, type Db } from '@/db';
import { isPartialToday, windowAverage, windowRange, windowStartMs } from '@/health/dailyStats';
import { localIsoDate } from '@/lib/dates';
import { trendOf } from '@/lib/time';

import type { MetricSummary } from './context';
import { buildInsights, type DailyPoint, type Insights } from './insights';

/** Metriche principali riassunte nel contesto (medie 7/30 giorni + trend). Solo aggregati. */
const SNAPSHOT_TYPES: { type: string; label: string }[] = [
  { type: 'steps', label: 'Steps per day' },
  { type: 'activeEnergy', label: 'Active energy per day' },
  { type: 'restingHeartRate', label: 'Resting heart rate' },
  { type: 'hrv', label: 'Heart rate variability (HRV)' },
  { type: 'weight', label: 'Weight' },
  { type: 'oxygenSaturation', label: 'Oxygen saturation' },
  { type: 'bloodPressureSystolic', label: 'Blood pressure systolic' },
  { type: 'bloodPressureDiastolic', label: 'Blood pressure diastolic' },
  { type: 'bloodGlucose', label: 'Blood glucose' },
  { type: 'dietaryEnergy', label: 'Calories eaten per day' },
];

const r1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

export interface HealthSnapshot {
  metrics: MetricSummary[];
  anomalies: string[];
  insights: Insights;
}

export async function buildHealthSnapshot(db: Db, now: Date): Promise<HealthSnapshot> {
  const to = now.getTime() + 1;
  // 30 giorni completi prima di oggi + oggi: stesse finestre della schermata Oggi (dailyStats).
  const from30 = windowStartMs(now, 30);
  const today = localIsoDate(now);
  const startToday = windowStartMs(now, 0);
  const metrics: MetricSummary[] = [];
  const anomalies: string[] = [];
  const series: Record<string, DailyPoint[]> = {};

  for (const { type, label } of SNAPSHOT_TYPES) {
    const { unit, days } = await healthQueries.dailyMetric(db, type, from30, to);
    if (!days.length) continue;
    series[type] = days;
    const w7 = windowAverage(type, days, today, 7);
    const w30 = windowAverage(type, days, today, 30);
    const last = days.at(-1)!;
    const partial = isPartialToday(type, last.day, today);
    // Ultimo giorno completo con dati (per i totali: non oggi, che è parziale).
    const lastComplete = partial ? days.at(-2) : last;
    const prov = await healthDataRepository.provenanceOf(db, type, partial ? startToday : null);
    metrics.push({
      label,
      unit: unit ?? '',
      avg7: r1(w7.avg),
      avg30: r1(w30.avg),
      days7: w7.daysWithData,
      days30: w30.daysWithData,
      last: lastComplete ? r1(lastComplete.value) : null,
      lastDay: lastComplete?.day ?? null,
      today: partial ? r1(last.value) : null,
      todayAsOf: partial ? (prov?.lastAt ?? null) : null,
      source: prov?.label ?? null,
      trend: trendOf(w7.avg, w30.avg),
    });

    // HRV in calo / frequenza a riposo in salita negli ultimi 5 giorni.
    const last5 = days.slice(-5).map((d) => d.value);
    if (last5.length === 5) {
      const falling = last5.every((v, i) => i === 0 || v <= (last5[i - 1] ?? v));
      const rising = last5.every((v, i) => i === 0 || v >= (last5[i - 1] ?? v));
      if (type === 'hrv' && falling && (last5[0] ?? 0) > (last5[4] ?? 0))
        anomalies.push('HRV has decreased for 5 consecutive days');
      if (type === 'restingHeartRate' && rising && (last5[4] ?? 0) - (last5[0] ?? 0) >= 4) {
        anomalies.push('Resting heart rate has risen for 5 consecutive days');
      }
    }
  }

  const nights = await healthDataRepository.nightsBetween(db, from30, to);
  if (nights.length) {
    const points = nights.map((n) => ({ day: n.day, value: n.asleepMin / 60 }));
    const w7 = windowAverage('sleep', points, today, 7);
    const w30 = windowAverage('sleep', points, today, 30);
    const lastNight = points.at(-1)!;
    // Il sonno va in testa: nel prompt compatto le metriche vengono troncate.
    metrics.unshift({
      label: 'Sleep per night',
      unit: 'hours',
      avg7: r1(w7.avg),
      avg30: r1(w30.avg),
      days7: w7.daysWithData,
      days30: w30.daysWithData,
      last: r1(lastNight.value),
      lastDay: lastNight.day,
      trend: trendOf(w7.avg, w30.avg),
    });
    const recent = nights.filter((n) => n.day >= windowRange('sleep', today, 7).from);
    const short = recent.filter((n) => n.asleepMin < 360).length;
    if (short >= 3)
      anomalies.push(`${short} of the last ${recent.length} nights had less than 6 hours of sleep`);
  }

  // Allenamenti: ultimi 7 giorni di calendario (oggi compreso, come la scheda di Oggi).
  const from7 = windowStartMs(now, 6);
  const workouts = await healthDataRepository.workoutsBetween(db, from7, to, 100);
  const workouts30 = await healthDataRepository.workoutsBetween(db, from30, to, 500);
  if (workouts30.length) {
    metrics.push({
      label: 'Workouts in the last 7 days (today included)',
      unit: 'sessions',
      avg7: workouts.length,
      avg30: r1((workouts30.length / 31) * 7),
      last: null,
      trend: trendOf(workouts.length, (workouts30.length / 31) * 7),
    });
  }

  const insights = buildInsights({
    today,
    steps: series.steps,
    activeEnergy: series.activeEnergy,
    restingHeartRate: series.restingHeartRate,
    hrv: series.hrv,
    weight: series.weight,
    nights,
    workouts7: workouts.length,
    workouts30: workouts30.length,
  });

  return { metrics, anomalies, insights };
}
