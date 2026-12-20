/**
 * Da dove viene un numero di salute: il dispositivo o l'app che l'ha registrato (dai metadati
 * salvati con il campione), altrimenti la piattaforma (Apple Salute / Health Connect) o "a mano".
 * Pura e testabile: l'interfaccia la traduce, il coach la riceve in inglese.
 */

export type Provenance =
  | { kind: 'device'; name: string }
  | { kind: 'app'; name: string }
  | { kind: 'platform'; platform: 'appleHealth' | 'healthConnect' }
  | { kind: 'manual' }
  | { kind: 'demo' };

/** App note di Health Connect (nome del pacchetto → nome da mostrare). */
const HC_APPS: Record<string, string> = {
  'com.google.android.apps.fitness': 'Fitbit / Google Fit',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.ouraring.oura': 'Oura',
  'com.withings.wiscale2': 'Withings',
  'com.whoop.android': 'WHOOP',
  'com.polar.polarflow': 'Polar Flow',
  'com.strava': 'Strava',
  'com.google.android.wearable.healthservices': 'Wear OS',
};

/** Nome breve di un dispositivo Apple dal tipo di prodotto (es. "Watch7,1" → "Apple Watch"). */
function appleDevice(productType: string | undefined): string | null {
  if (!productType) return null;
  if (productType.startsWith('Watch')) return 'Apple Watch';
  if (productType.startsWith('iPhone')) return 'iPhone';
  if (productType.startsWith('iPad')) return 'iPad';
  return null;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Provenienza di una riga di `metrics` (colonna `source` + metadati JSON). */
export function provenanceFromRow(
  source: string,
  metadata: Record<string, unknown> | null,
): Provenance[] {
  if (source === 'manual') return [{ kind: 'manual' }];
  if (source === 'demo') return [{ kind: 'demo' }];
  // Integrazione diretta: il nome del dispositivo Withings se noto, altrimenti Withings.
  if (source === 'withings') {
    const device = typeof metadata?.device === 'string' && metadata.device ? metadata.device : null;
    return [device ? { kind: 'device', name: device } : { kind: 'app', name: 'Withings' }];
  }
  const platform: Provenance = {
    kind: 'platform',
    platform: source === 'health_connect' ? 'healthConnect' : 'appleHealth',
  };
  if (!metadata) return [platform];

  // Totali del giorno: i dispositivi che hanno contribuito (salvati dalla sincronizzazione).
  const devices = Array.isArray(metadata.devices)
    ? metadata.devices.filter((d): d is string => typeof d === 'string' && d.length > 0)
    : [];
  if (devices.length) {
    return [...new Set(devices)].slice(0, 2).map((name) => ({ kind: 'device', name }));
  }

  // Totali del giorno di Health Connect: le app che hanno contribuito.
  const origins = Array.isArray(metadata.origins)
    ? metadata.origins.filter((o): o is string => typeof o === 'string')
    : [];
  const apps = [...new Set(origins.map((o) => HC_APPS[o]).filter((a): a is string => !!a))];
  if (apps.length) return apps.slice(0, 2).map((name) => ({ kind: 'app', name }));

  const device = appleDevice(str(metadata.productType));
  if (device) return [{ kind: 'device', name: device }];

  const origin = str(metadata.origin);
  const name = str(metadata.originName);
  if (source === 'health_connect' && origin) {
    const app = HC_APPS[origin];
    return app ? [{ kind: 'app', name: app }] : [platform];
  }
  // Apple Salute: i dati del Watch e dell'iPhone hanno come "app" com.apple.health.<id>.
  if (origin?.startsWith('com.apple.health')) return name ? [{ kind: 'device', name }] : [platform];
  if (name) return [{ kind: 'app', name }];
  return [platform];
}

/** In inglese per il coach (es. "Apple Watch + iPhone", "Apple Health", "entered by hand"). */
export function provenanceText(p: readonly Provenance[]): string | null {
  if (!p.length) return null;
  return p
    .map((x) => {
      switch (x.kind) {
        case 'device':
        case 'app':
          return x.name;
        case 'platform':
          return x.platform === 'healthConnect' ? 'Health Connect' : 'Apple Health';
        case 'manual':
          return 'entered by hand';
        case 'demo':
          return 'demo data';
      }
    })
    .join(' + ');
}

/** Metadati da salvare con un campione Apple Salute: app, nome del dispositivo e tipo di prodotto. */
export function hkOriginMetadata(sample: {
  sourceRevision?: { source?: { name?: string; bundleIdentifier?: string }; productType?: string };
}): Record<string, string> | undefined {
  const rev = sample.sourceRevision;
  const src = rev?.source;
  if (!src) return undefined;
  const out: Record<string, string> = {};
  const origin = src.bundleIdentifier ?? src.name;
  if (origin) out.origin = origin;
  if (src.name) out.originName = src.name;
  if (rev?.productType) out.productType = rev.productType;
  return Object.keys(out).length ? out : undefined;
}

/** Nome breve del dispositivo di un campione (per i totali del giorno). */
export function hkDeviceName(sample: {
  sourceRevision?: { source?: { name?: string; bundleIdentifier?: string }; productType?: string };
}): string | null {
  const rev = sample.sourceRevision;
  const device = appleDevice(rev?.productType);
  if (device) return device;
  return rev?.source?.name ?? null;
}
