/**
 * Domande dell'onboarding per scegliere l'AI senza dover capire cos'è una chiave API.
 * - AI del telefono disponibile → un tocco (con la possibilità di scegliere un servizio online).
 * - Altrimenti: «Hai già credito API?» → servizi online; no → «Hai un account Google?» → Gemini;
 *   no → si configura più tardi (l'app funziona anche senza AI).
 */
export type WizardStage = 'device' | 'askApi' | 'askGoogle' | 'cloud' | 'later';

export function nextStage(stage: WizardStage, answer: boolean): WizardStage {
  if (stage === 'askApi') return answer ? 'cloud' : 'askGoogle';
  if (stage === 'askGoogle') return answer ? 'cloud' : 'later';
  return stage;
}
