import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '@/config/settingsSchema';

export const DEFAULT_LANGUAGE: SupportedLanguage = 'it';

/**
 * Cinese tradizionale (Taiwan, Hong Kong, Macao, o script Hant esplicito) → zh-TW.
 * Il cinese semplificato (zh-Hans, zh-CN, zh-SG) non è supportato: si passa alla lingua successiva.
 */
function traditionalChinese(tag: string): boolean {
  const parts = tag.split(/[-_]/);
  if (parts[0] !== 'zh') return false;
  if (parts.includes('hant')) return true;
  if (parts.includes('hans')) return false;
  return parts.some((p) => p === 'tw' || p === 'hk' || p === 'mo');
}

/** Lingua effettiva: preferenza esplicita, altrimenti prima lingua di sistema supportata, altrimenti italiano. */
export function resolveLanguage(
  preference: 'system' | SupportedLanguage,
  deviceLanguageCodes: readonly (string | null | undefined)[],
): SupportedLanguage {
  if (preference !== 'system') return preference;
  for (const code of deviceLanguageCodes) {
    const tag = code?.toLowerCase();
    if (!tag) continue;
    if (traditionalChinese(tag)) return 'zh-TW';
    const base = tag.split(/[-_]/)[0];
    if (base && base !== 'zh' && (SUPPORTED_LANGUAGES as readonly string[]).includes(base)) {
      return base as SupportedLanguage;
    }
  }
  return DEFAULT_LANGUAGE;
}
