/**
 * Zone cardiache degli allenamenti, calcolate sul telefono dai campioni di frequenza cardiaca
 * già sincronizzati (Apple Salute / Health Connect), così funzionano su iOS e Android e con un OTA.
 *
 * - FC massima stimata con la formula di Tanaka (208 − 0,7 × età), più precisa di 220 − età.
 * - 5 zone in % della FC massima: Z1 50–60, Z2 60–70, Z3 70–80, Z4 80–90, Z5 ≥ 90.
 *   Sotto il 50% il tempo non conta in nessuna zona.
 * - Ogni campione vale il tempo fino al successivo, al massimo 60 s (buchi senza dati non contano).
 */

export const ZONE_LOWER_PCT = [0.5, 0.6, 0.7, 0.8, 0.9] as const;
const MAX_SAMPLE_GAP_MS = 60_000;

export interface HrSample {
  at: number;
  bpm: number;
}

export interface WorkoutHeartRate {
  avgHr: number;
  maxHr: number;
  /** Minuti in Z1…Z5 (arrotondati), sempre 5 valori. */
  zoneMin: number[];
}

export function maxHeartRateForAge(age: number | null): number | null {
  if (age == null || age < 10 || age > 110) return null;
  return Math.round(208 - 0.7 * age);
}

export function ageFromBirthDate(birthDate: string | null | undefined, now: Date): number | null {
  if (!birthDate) return null;
  const d = new Date(`${birthDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

/** Zona 1…5 di un valore, o 0 se sotto la zona 1. */
export function zoneOf(bpm: number, hrMax: number): number {
  const pct = bpm / hrMax;
  let zone = 0;
  ZONE_LOWER_PCT.forEach((lo, i) => {
    if (pct >= lo) zone = i + 1;
  });
  return zone;
}

/** Limiti in bpm delle zone (inizio di Z1…Z5), per mostrarli o spiegarli al coach. */
export function zoneBounds(hrMax: number): number[] {
  return ZONE_LOWER_PCT.map((p) => Math.round(p * hrMax));
}

/**
 * Tempo nelle zone fra `startAt` e `endAt`. Null se i campioni sono troppo pochi (meno di 3)
 * per dire qualcosa di sensato.
 */
export function workoutHeartRate(
  samples: HrSample[],
  startAt: number,
  endAt: number,
  hrMax: number | null,
): WorkoutHeartRate | null {
  const s = samples
    .filter((x) => x.at >= startAt && x.at <= endAt && x.bpm > 25 && x.bpm < 250)
    .sort((a, b) => a.at - b.at);
  if (s.length < 3) return null;
  const zoneMs = [0, 0, 0, 0, 0];
  let weighted = 0;
  let total = 0;
  let max = 0;
  s.forEach((x, i) => {
    const next = s[i + 1]?.at ?? endAt;
    const ms = Math.max(0, Math.min(next - x.at, MAX_SAMPLE_GAP_MS));
    weighted += x.bpm * ms;
    total += ms;
    max = Math.max(max, x.bpm);
    if (hrMax) {
      const z = zoneOf(x.bpm, hrMax);
      if (z > 0) zoneMs[z - 1]! += ms;
    }
  });
  return {
    avgHr: Math.round(total > 0 ? weighted / total : s.reduce((a, x) => a + x.bpm, 0) / s.length),
    maxHr: Math.round(max),
    zoneMin: zoneMs.map((ms) => Math.round(ms / 60_000)),
  };
}
