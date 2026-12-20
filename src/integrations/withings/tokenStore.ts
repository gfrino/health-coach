import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

/**
 * Token Withings: solo nel portachiavi del telefono (mai nel DB, mai nei backup).
 * AFTER_FIRST_UNLOCK: servono anche alla sincronizzazione in background.
 */
const KEY = 'hc.withings.tokens';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const tokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  /** Scadenza dell'access token (ms epoch). */
  expiresAt: z.number(),
  userId: z.string(),
  scope: z.string(),
  connectedAt: z.number(),
});

export type WithingsTokens = z.infer<typeof tokensSchema>;

export async function loadTokens(): Promise<WithingsTokens | null> {
  const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
  if (!raw) return null;
  try {
    const parsed = tokensSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const saveTokens = (tokens: WithingsTokens) =>
  SecureStore.setItemAsync(KEY, JSON.stringify(tokens), OPTIONS);

export const clearTokens = () => SecureStore.deleteItemAsync(KEY, OPTIONS);
