import {
  BiologicalSex,
  getBiologicalSexAsync,
  getDateOfBirthAsync,
  getMostRecentQuantitySample,
  getRequestStatusForAuthorization,
  isHealthDataAvailableAsync,
  queryQuantitySamples,
  requestAuthorization,
  type ObjectTypeIdentifier,
} from '@kingstinct/react-native-healthkit';

import { HEALTHKIT_CHARACTERISTICS, permissionIdentifiers } from '../healthDataTypes';
import type { NormalizedMetric } from '../model';
import { isOwnFoodSample, normalizeQuantitySample } from '../normalize/healthKit';
import type { ConnectResult, HealthAvailability, ProfilePrefill } from '../types';

export async function getAvailability(): Promise<HealthAvailability> {
  return (await isHealthDataAvailableAsync()) ? 'available' : 'unavailable';
}

/**
 * Chiede il permesso di SOLA LETTURA per tutti i tipi del catalogo.
 * HealthKit non rivela quali tipi di lettura l'utente ha concesso: il sync saprà solo se arrivano dati.
 */
export async function requestReadAccess(): Promise<ConnectResult> {
  const toRead = [
    ...permissionIdentifiers('ios'),
    ...HEALTHKIT_CHARACTERISTICS,
  ] as unknown as readonly ObjectTypeIdentifier[];
  const completed = await requestAuthorization({ toRead });
  return { completed };
}

export async function readProfilePrefill(): Promise<ProfilePrefill> {
  const out: ProfilePrefill = {};
  const [sex, birth, height, weight] = await Promise.allSettled([
    getBiologicalSexAsync(),
    getDateOfBirthAsync(),
    getMostRecentQuantitySample('HKQuantityTypeIdentifierHeight', 'cm'),
    getMostRecentQuantitySample('HKQuantityTypeIdentifierBodyMass', 'kg'),
  ]);
  if (sex.status === 'fulfilled') {
    if (sex.value === BiologicalSex.female) out.sex = 'female';
    else if (sex.value === BiologicalSex.male) out.sex = 'male';
    else if (sex.value === BiologicalSex.other) out.sex = 'other';
  }
  if (birth.status === 'fulfilled' && birth.value) {
    out.birthDate = birth.value.toISOString().slice(0, 10);
  }
  if (height.status === 'fulfilled' && height.value)
    out.heightCm = Math.round(height.value.quantity);
  if (weight.status === 'fulfilled' && weight.value) {
    out.weightKg = Math.round(weight.value.quantity * 10) / 10;
  }
  return out;
}

/**
 * Ultima pesata e ultima altezza lette direttamente da Apple Salute, senza aspettare la
 * sincronizzazione completa (che legge prima migliaia di campioni di frequenza cardiaca e può
 * fermarsi prima di arrivare al peso). Ordine esplicito dal più recente: senza, HealthKit non
 * garantisce l'ordine e "limit: 1" può restituire il campione più vecchio. Le misure scritte
 * dall'app stessa si saltano (sono già nel DB).
 */
export async function readLatestBody(): Promise<NormalizedMetric[]> {
  const ids = [
    ['HKQuantityTypeIdentifierBodyMass', 'kg'],
    ['HKQuantityTypeIdentifierHeight', 'cm'],
  ] as const;
  const out: NormalizedMetric[] = [];
  for (const [id, unit] of ids) {
    const samples = await queryQuantitySamples(id, { limit: 10, ascending: false, unit });
    const latest = samples
      .map((x) => normalizeQuantitySample(id, x as never))
      .find((m): m is NormalizedMetric => m !== null);
    if (latest) out.push(latest);
  }
  return out;
}

const BODY_READ = [
  'HKQuantityTypeIdentifierBodyMass',
  'HKQuantityTypeIdentifierHeight',
] as unknown as readonly ObjectTypeIdentifier[];

/**
 * Lettura di peso e altezza mai chiesta a iOS (collegamento fatto con una versione vecchia, o
 * scheda dei permessi chiusa a metà): la chiede ora. Se iOS l'ha già chiesta non mostra niente.
 * Solo in primo piano (apre la scheda di Apple Salute).
 */
export async function askBodyRead(): Promise<void> {
  // iOS mostra la scheda solo se serve: chiamarla sempre è sicuro, e non dipende dallo stato
  // riportato (che può dire "non serve" anche quando la lettura non è mai stata decisa).
  await requestAuthorization({ toRead: BODY_READ });
}

/** Diagnostica: cosa restituisce davvero Apple Salute per il peso (anche le misure dell'app). */
export async function bodyDiagnostics(): Promise<string> {
  const step = async (fn: () => Promise<string>) => {
    try {
      return await fn();
    } catch (e) {
      return `error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 120);
    }
  };
  const ask = await step(async () =>
    String(Number(await getRequestStatusForAuthorization({ toRead: BODY_READ }))),
  );
  const query = await step(async () => {
    const samples = await queryQuantitySamples('HKQuantityTypeIdentifierBodyMass', {
      limit: 50,
      ascending: false,
      unit: 'kg',
    });
    const own = samples.filter((x) => isOwnFoodSample(x as never)).length;
    const first = samples[0];
    const src = first?.sourceRevision?.source;
    return `n=${samples.length} own=${own}${
      first
        ? ` · ${Math.round(first.quantity * 100) / 100} kg · ${first.endDate.toLocaleString()} · ${src?.bundleIdentifier ?? src?.name ?? '?'}`
        : ''
    }`;
  });
  return `ask=${ask} · ${query}`;
}

/** Diagnostica: chiede ora la lettura di peso e altezza e dice com'è andata. */
export async function requestBodyReadNow(): Promise<string> {
  try {
    const ok = await requestAuthorization({ toRead: BODY_READ });
    return `request: ${String(ok)}`;
  } catch (e) {
    return `request error: ${e instanceof Error ? e.message : String(e)}`;
  }
}
