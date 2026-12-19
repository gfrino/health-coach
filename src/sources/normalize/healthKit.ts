import { hkOriginMetadata } from '@/health/provenance';
import { localIsoDate } from '@/lib/dates';

import {
  METRIC_UNITS,
  SleepStage,
  type MetricType,
  type NormalizedMetric,
  type NormalizedWorkout,
  type StageInterval,
} from '../model';
import { categoryValue, HK_EXTRA_QUANTITIES, type HKExtraCategory } from '../hkExtra';

/**
 * Normalizzazione HealthKit → modello comune. Funzioni pure: ricevono oggetti "a forma di"
 * campione HealthKit, così sono testabili senza dispositivo.
 */

export const SOURCE_APPLE_HEALTH = 'apple_health';

export interface HKQuantityMapping {
  type: MetricType;
  /** Unità richiesta a HealthKit (stringa HKUnit); assente = unità preferita dell'utente. */
  unit?: string;
  /** Moltiplicatore verso l'unità canonica (es. HealthKit restituisce le percentuali come 0–1). */
  scale?: number;
  /** Cumulativa: il sync usa le statistiche giornaliere deduplicate tra dispositivi. */
  cumulative?: boolean;
  /** Versione di iOS in cui il tipo esiste. */
  minIos?: number;
}

/** Tipi quantità HealthKit → metrica normalizzata. */
const BASE_HK_QUANTITY: Record<string, HKQuantityMapping> = {
  HKQuantityTypeIdentifierStepCount: { type: 'steps', unit: 'count', cumulative: true },
  HKQuantityTypeIdentifierDistanceWalkingRunning: { type: 'distance', unit: 'm', cumulative: true },
  HKQuantityTypeIdentifierDistanceCycling: { type: 'distance', unit: 'm', cumulative: true },
  HKQuantityTypeIdentifierFlightsClimbed: { type: 'floors', unit: 'count', cumulative: true },
  HKQuantityTypeIdentifierActiveEnergyBurned: {
    type: 'activeEnergy',
    unit: 'kcal',
    cumulative: true,
  },
  HKQuantityTypeIdentifierBasalEnergyBurned: {
    type: 'restingEnergy',
    unit: 'kcal',
    cumulative: true,
  },
  HKQuantityTypeIdentifierHeartRate: { type: 'heartRate', unit: 'count/min' },
  HKQuantityTypeIdentifierRestingHeartRate: { type: 'restingHeartRate', unit: 'count/min' },
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: { type: 'hrv', unit: 'ms' },
  HKQuantityTypeIdentifierVO2Max: { type: 'vo2max', unit: 'ml/kg*min' },
  HKQuantityTypeIdentifierBodyMass: { type: 'weight', unit: 'kg' },
  HKQuantityTypeIdentifierHeight: { type: 'height', unit: 'cm' },
  HKQuantityTypeIdentifierBodyMassIndex: { type: 'bmi', unit: 'count' },
  HKQuantityTypeIdentifierBodyFatPercentage: { type: 'bodyFat', unit: '%', scale: 100 },
  HKQuantityTypeIdentifierLeanBodyMass: { type: 'leanMass', unit: 'kg' },
  HKQuantityTypeIdentifierBloodPressureSystolic: { type: 'bloodPressureSystolic', unit: 'mmHg' },
  HKQuantityTypeIdentifierBloodPressureDiastolic: { type: 'bloodPressureDiastolic', unit: 'mmHg' },
  HKQuantityTypeIdentifierBloodGlucose: { type: 'bloodGlucose', unit: 'mg/dL' },
  HKQuantityTypeIdentifierOxygenSaturation: { type: 'oxygenSaturation', unit: '%', scale: 100 },
  HKQuantityTypeIdentifierRespiratoryRate: { type: 'respiratoryRate', unit: 'count/min' },
  HKQuantityTypeIdentifierBodyTemperature: { type: 'bodyTemperature', unit: 'degC' },
  HKQuantityTypeIdentifierDietaryEnergyConsumed: {
    type: 'dietaryEnergy',
    unit: 'kcal',
    cumulative: true,
  },
  HKQuantityTypeIdentifierDietaryProtein: { type: 'protein', unit: 'g', cumulative: true },
  HKQuantityTypeIdentifierDietaryCarbohydrates: { type: 'carbs', unit: 'g', cumulative: true },
  HKQuantityTypeIdentifierDietaryFatTotal: { type: 'fat', unit: 'g', cumulative: true },
  HKQuantityTypeIdentifierDietaryWater: { type: 'water', unit: 'mL', cumulative: true },
  HKQuantityTypeIdentifierDietaryCaffeine: { type: 'caffeine', unit: 'mg', cumulative: true },
};

/** Tutti i tipi quantità letti: quelli storici più il resto di Apple Salute (hkExtra). */
export const HK_QUANTITY: Record<string, HKQuantityMapping> = {
  ...BASE_HK_QUANTITY,
  ...Object.fromEntries(
    HK_EXTRA_QUANTITIES.map((x) => [
      x.hk,
      { type: x.type, unit: x.unit, scale: x.scale, cumulative: x.cumulative, minIos: x.minIos },
    ]),
  ),
};

export const HK_SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
export const HK_MINDFUL = 'HKCategoryTypeIdentifierMindfulSession';
export const HK_MENSTRUAL_FLOW = 'HKCategoryTypeIdentifierMenstrualFlow';

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export interface HKSampleLike {
  uuid: string;
  startDate: Date;
  endDate: Date;
  sourceRevision?: {
    source?: { name?: string; bundleIdentifier?: string };
    /** Es. "Watch7,1", "iPhone17,2": dice se il dato è dell'Apple Watch o dell'iPhone. */
    productType?: string;
  };
  metadata?: Record<string, unknown>;
}

/**
 * Metadato dei campioni che l'app scrive in Apple Salute dal diario alimentare (valore: id della
 * voce). Rileggendoli si conterebbero due volte: si escludono nelle query e qui.
 */
export const FOOD_ENTRY_METADATA_KEY = 'AlbAFoodEntry';

export const isOwnFoodSample = (s: HKSampleLike): boolean =>
  s.metadata?.[FOOD_ENTRY_METADATA_KEY] !== undefined;

/** Tipi che l'app scrive dal diario alimentare (e che quindi vanno filtrati in lettura). */
export const FOOD_WRITE_TYPES = [
  'HKQuantityTypeIdentifierDietaryEnergyConsumed',
  'HKQuantityTypeIdentifierDietaryProtein',
  'HKQuantityTypeIdentifierDietaryCarbohydrates',
  'HKQuantityTypeIdentifierDietaryFatTotal',
  'HKQuantityTypeIdentifierDietaryFiber',
  'HKQuantityTypeIdentifierDietarySugar',
  'HKQuantityTypeIdentifierDietaryFatSaturated',
  'HKQuantityTypeIdentifierDietarySodium',
  // Acqua aggiunta con la goccia del diario.
  'HKQuantityTypeIdentifierDietaryWater',
  // Valori tracciati nel diario (Altri valori), quelli che Apple Salute conosce.
  'HKQuantityTypeIdentifierDietaryCaffeine',
  'HKQuantityTypeIdentifierDietaryCholesterol',
  'HKQuantityTypeIdentifierDietaryPotassium',
  'HKQuantityTypeIdentifierDietaryMagnesium',
  'HKQuantityTypeIdentifierDietaryCalcium',
  'HKQuantityTypeIdentifierDietaryIron',
  'HKQuantityTypeIdentifierDietaryVitaminC',
  'HKQuantityTypeIdentifierDietaryVitaminD',
  // Peso e altezza scritti a mano nel profilo.
  'HKQuantityTypeIdentifierBodyMass',
  'HKQuantityTypeIdentifierHeight',
] as const;

/** App, nome del dispositivo e tipo di prodotto del campione (per mostrare da dove viene). */
const origin = (s: HKSampleLike) => hkOriginMetadata(s);

export function normalizeQuantitySample(
  identifier: string,
  sample: HKSampleLike & { quantity: number; unit?: string },
): NormalizedMetric | null {
  const m = HK_QUANTITY[identifier];
  if (!m || !Number.isFinite(sample.quantity) || isOwnFoodSample(sample)) return null;
  return {
    type: m.type,
    value: round(sample.quantity * (m.scale ?? 1)),
    // Senza unità chiesta resta quella preferita, che HealthKit indica nel campione.
    unit: m.unit ? unitOf(m.type) : (sample.unit ?? unitOf(m.type)),
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
    metadata: origin(sample),
  };
}

/** Statistica giornaliera HealthKit (già deduplicata tra iPhone e Watch) → una riga per giorno. */
export function normalizeDailyStatistic(
  identifier: string,
  stat: { startDate?: Date; endDate?: Date; sumQuantity?: { quantity: number } },
  /** Solo per oggi: dispositivi che hanno contribuito e ora dell'ultimo campione. */
  detail?: { devices: string[]; lastAt: number | null } | null,
): NormalizedMetric | null {
  const m = HK_QUANTITY[identifier];
  if (!m || !stat.startDate || !stat.endDate || !stat.sumQuantity) return null;
  const value = stat.sumQuantity.quantity * (m.scale ?? 1);
  if (!Number.isFinite(value) || value <= 0) return null;
  const day = localIsoDate(stat.startDate);
  return {
    type: m.type,
    value: round(value),
    unit: unitOf(m.type),
    startAt: stat.startDate.getTime(),
    endAt: stat.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    // Una riga per tipo e giorno: la risincronizzazione la sovrascrive.
    sourceId: `daily:${identifier}:${day}`,
    metadata: detail
      ? {
          aggregate: 'day',
          ...(detail.devices.length ? { devices: detail.devices } : {}),
          ...(detail.lastAt ? { lastAt: detail.lastAt } : {}),
        }
      : { aggregate: 'day' },
  };
}

/** Codici HKCategoryValueSleepAnalysis → fasi comuni. */
export function hkSleepStage(value: number): SleepStage | null {
  switch (value) {
    case 0:
      return SleepStage.InBed;
    case 1:
      return SleepStage.Asleep;
    case 2:
      return SleepStage.Awake;
    case 3:
      return SleepStage.Light;
    case 4:
      return SleepStage.Deep;
    case 5:
      return SleepStage.REM;
    default:
      return null;
  }
}

export function normalizeSleepSample(
  sample: HKSampleLike & { value: number },
): NormalizedMetric | null {
  const stage = hkSleepStage(sample.value);
  if (stage === null) return null;
  return {
    type: 'sleepStage',
    value: stage,
    unit: 'stage',
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
    metadata: origin(sample),
  };
}

export function toStageInterval(
  m: Pick<NormalizedMetric, 'value' | 'startAt' | 'endAt'>,
): StageInterval {
  return { stage: m.value as SleepStage, startAt: m.startAt, endAt: m.endAt };
}

export function normalizeMindfulSample(sample: HKSampleLike): NormalizedMetric {
  return {
    type: 'mindfulness',
    value: round((sample.endDate.getTime() - sample.startDate.getTime()) / 60000, 1),
    unit: 'min',
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
  };
}

/** Tipo categoria del resto di Apple Salute (eventi, sintomi, test…) → una riga per campione. */
export function normalizeExtraCategorySample(
  def: Pick<HKExtraCategory, 'type' | 'kind'>,
  sample: HKSampleLike & { value: number },
): NormalizedMetric | null {
  if (isOwnFoodSample(sample)) return null;
  const value = categoryValue(def.kind, sample.value);
  if (value === null) return null;
  return {
    type: def.type,
    value,
    unit: unitOf(def.type),
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
    metadata: origin(sample),
  };
}

/** Stato d'animo di Apple (iOS 18): valenza da -1 (molto spiacevole) a +1 (molto piacevole). */
export function normalizeStateOfMind(
  sample: HKSampleLike & { valence: number },
): NormalizedMetric | null {
  if (isOwnFoodSample(sample) || !Number.isFinite(sample.valence)) return null;
  return {
    type: 'stateOfMind',
    value: round(sample.valence),
    unit: unitOf('stateOfMind'),
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
    metadata: origin(sample),
  };
}

/** HKCategoryValueMenstrualFlow: 1 non specificato, 2 leggero, 3 medio, 4 abbondante, 5 nessuno. */
export function normalizeMenstrualSample(
  sample: HKSampleLike & { value: number },
): NormalizedMetric | null {
  const level = { 1: 1, 2: 1, 3: 2, 4: 3, 5: 0 }[sample.value];
  if (level === undefined) return null;
  return {
    type: 'menstrualFlow',
    value: level,
    unit: 'level',
    startAt: sample.startDate.getTime(),
    endAt: sample.endDate.getTime(),
    source: SOURCE_APPLE_HEALTH,
    sourceId: sample.uuid,
  };
}

export interface HKWorkoutLike extends HKSampleLike {
  workoutActivityType: number;
  duration?: { quantity: number; unit?: string };
  totalEnergyBurned?: { quantity: number; unit?: string };
  totalDistance?: { quantity: number; unit?: string };
}

/**
 * HKWorkoutActivityType → nome comune. Elenco completo dei tipi di Apple (prima mancavano gli
 * sport, es. il tennis, che finivano come "other"). I codici deprecati puntano al tipo attuale.
 */
export const HK_ACTIVITY: Record<number, string> = {
  1: 'americanFootball',
  2: 'archery',
  3: 'australianFootball',
  4: 'badminton',
  5: 'baseball',
  6: 'basketball',
  7: 'bowling',
  8: 'boxing',
  9: 'climbing',
  10: 'cricket',
  11: 'crossTraining',
  12: 'curling',
  13: 'cycling',
  14: 'dance',
  15: 'dance',
  16: 'elliptical',
  17: 'equestrianSports',
  18: 'fencing',
  19: 'fishing',
  20: 'functionalStrength',
  21: 'golf',
  22: 'gymnastics',
  23: 'handball',
  24: 'hiking',
  25: 'hockey',
  26: 'hunting',
  27: 'lacrosse',
  28: 'martialArts',
  29: 'mindAndBody',
  30: 'mixedCardio',
  31: 'paddleSports',
  32: 'play',
  33: 'preparationAndRecovery',
  34: 'racquetball',
  35: 'rowing',
  36: 'rugby',
  37: 'running',
  38: 'sailing',
  39: 'skating',
  40: 'snowSports',
  41: 'soccer',
  42: 'softball',
  43: 'squash',
  44: 'stairClimbing',
  45: 'surfing',
  46: 'swimming',
  47: 'tableTennis',
  48: 'tennis',
  49: 'trackAndField',
  50: 'strength',
  51: 'volleyball',
  52: 'walking',
  53: 'waterFitness',
  54: 'waterPolo',
  55: 'waterSports',
  56: 'wrestling',
  57: 'yoga',
  58: 'barre',
  59: 'coreTraining',
  60: 'crossCountrySkiing',
  61: 'downhillSkiing',
  62: 'flexibility',
  63: 'hiit',
  64: 'jumpRope',
  65: 'kickboxing',
  66: 'pilates',
  67: 'snowboarding',
  68: 'stairClimbing',
  69: 'stepTraining',
  70: 'wheelchair',
  71: 'wheelchair',
  72: 'taiChi',
  73: 'mixedCardio',
  74: 'handCycling',
  75: 'discSports',
  76: 'fitnessGaming',
  77: 'dance',
  78: 'dance',
  79: 'pickleball',
  80: 'cooldown',
  82: 'triathlon',
  83: 'transition',
  84: 'diving',
};

export function normalizeWorkout(w: HKWorkoutLike): NormalizedWorkout {
  const energy = w.totalEnergyBurned;
  const distance = w.totalDistance;
  return {
    activityType: HK_ACTIVITY[w.workoutActivityType] ?? 'other',
    startAt: w.startDate.getTime(),
    endAt: w.endDate.getTime(),
    durationS: w.duration
      ? round(toSeconds(w.duration))
      : round((w.endDate.getTime() - w.startDate.getTime()) / 1000),
    energyKcal: energy ? round(toKcal(energy)) : null,
    distanceM: distance ? round(toMeters(distance)) : null,
    source: SOURCE_APPLE_HEALTH,
    sourceId: w.uuid,
    metadata: { hkActivityType: w.workoutActivityType, ...origin(w) },
  };
}

function toSeconds(q: { quantity: number; unit?: string }) {
  if (q.unit === 'min') return q.quantity * 60;
  if (q.unit === 'hr') return q.quantity * 3600;
  return q.quantity;
}
function toKcal(q: { quantity: number; unit?: string }) {
  if (q.unit === 'kJ') return q.quantity / 4.184;
  if (q.unit === 'cal') return q.quantity / 1000;
  return q.quantity;
}
function toMeters(q: { quantity: number; unit?: string }) {
  if (q.unit === 'km') return q.quantity * 1000;
  if (q.unit === 'mi') return q.quantity * 1609.344;
  return q.quantity;
}

const unitOf = (t: MetricType) => METRIC_UNITS[t];

export { localIsoDate as localDay } from '@/lib/dates';
