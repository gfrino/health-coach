import { firstSentence } from '../digests';

describe('testo della notifica', () => {
  it('prima frase per la notifica, senza markdown', () => {
    expect(firstSentence('**Hai dormito 7 h 10.** Ottimo! Oggi punta a camminare.')).toBe(
      'Hai dormito 7 h 10.',
    );
    expect(firstSentence('a'.repeat(200)).length).toBe(150);
  });
});
