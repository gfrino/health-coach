import { getShareExtensionKey } from 'expo-share-intent';

/**
 * Link di sistema: la condivisione da un'altra app apre AlbA con un URL
 * "…dataUrl=<scheme>ShareKey". Non è una route: si va alla home e il file viene
 * importato da <ShareIntentImporter /> (app/_layout.tsx).
 * Anche "healthcoach://withings-auth?code=…" (fine del login Withings) non è una route.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  // Ritorno dal login Withings: lo legge expo-web-browser, non è una route (Android lo passa anche al router).
  if (path.includes('withings-auth')) return '/integrations';
  try {
    return path.includes(`dataUrl=${getShareExtensionKey()}`) ? '/' : path;
  } catch {
    return '/';
  }
}
