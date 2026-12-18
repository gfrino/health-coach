import { getLocales } from 'expo-localization';

import type { SupportedLanguage } from '@/config/settingsSchema';

const DEFAULT_TAG: Record<SupportedLanguage, string> = {
  it: 'it-IT',
  en: 'en-US',
  de: 'de-DE',
  fr: 'fr-FR',
  'zh-TW': 'zh-TW',
};

/** Codice ISO 639-1 della lingua (es. "zh" per zh-TW), per le API che non accettano la regione. */
export function isoLanguage(language: SupportedLanguage): string {
  return language.split('-')[0] ?? language;
}

/** Locale per voce (es. "it-CH" se il telefono è in italiano svizzero, altrimenti il default). */
export function speechLocale(language: SupportedLanguage): string {
  // Cinese: tag di default fisso (zh-TW), per non finire sulla voce del cinese semplificato.
  if (language === 'zh-TW') return DEFAULT_TAG[language];
  const device = getLocales().find((l) => l.languageCode === language);
  return device?.languageTag ?? DEFAULT_TAG[language];
}
