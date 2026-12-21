/**
 * Pulizia del testo scritto dall'AI prima di mostrarlo, leggerlo ad alta voce o metterlo in una
 * notifica. Alcuni modelli (es. OpenAI) a volte avvolgono la risposta in blocchi di "canvas" o
 * direttive dell'interfaccia di ChatGPT (`:::writing{variant="standard" id="62184"} … :::`)
 * o aggiungono segni di citazione: in Alba sarebbero testo illeggibile.
 */

/** Direttiva di apertura (`:::writing{…}`, `::name[…]{…}`) o chiusura (`:::`) di un blocco. */
const DIRECTIVE = /(^|\s):{2,}[a-z][\w-]*(?:\[[^\]\n]*\])?(?:\{[^}\n]*\})?/gi;
const FENCE_CLOSE = /(^|\s):{3,}(?=\s|$)/g;
/** Citazioni di ChatGPT: caratteri privati (U+E200–U+E2FF) e marcatori 【…†…】. */
const CITE_BLOCK = /\uE200[^\uE201]*\uE201/g;
const PRIVATE_USE = /[\uE000-\uF8FF]/g;
const CITATION = /【[^】\n]*†[^】\n]*】/g;

export function stripModelArtifacts(text: string): string {
  if (!text) return text;
  return text
    .replace(CITE_BLOCK, '')
    .replace(CITATION, '')
    .replace(PRIVATE_USE, '')
    .replace(DIRECTIVE, '$1')
    .replace(FENCE_CLOSE, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+/, '');
}
