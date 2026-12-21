/**
 * I check-in a orario fisso (mattino e sera) sono stati tolti nella 1.48.0: ora ogni notifica
 * nasce dai dati (vedi rules.ts). Resta qui l'utilità per il testo della notifica.
 */

import { stripModelArtifacts } from '@/ai/cleanText';

/** Identificativo delle vecchie notifiche programmate, da cancellare se ancora in attesa. */
export const LEGACY_CHECKIN_PREFIX = 'checkin:';

/** Prima frase, senza markdown, per il testo della notifica. */
export function firstSentence(text: string, max = 150): string {
  const plain = stripModelArtifacts(text)
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const m = plain.match(/^(.+?[.!?])(\s|$)/);
  const s = (m?.[1] ?? plain).trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}
