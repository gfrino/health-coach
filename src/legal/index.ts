import type { SupportedLanguage } from '@/config/settingsSchema';

import { de } from './content/de';
import { en } from './content/en';
import { fr } from './content/fr';
import { it } from './content/it';
import type { LegalDoc } from './developer';

export { DEVELOPER, LEGAL_DOCS, LEGAL_UPDATED, type LegalDoc } from './developer';

// zh-TW: testi legali in inglese (nessuna traduzione legale verificata).
const CONTENT: Record<SupportedLanguage, Record<LegalDoc, string>> = {
  it,
  en,
  de,
  fr,
  'zh-TW': en,
};

export function legalDocument(doc: LegalDoc, language: SupportedLanguage): string {
  return CONTENT[language][doc];
}
