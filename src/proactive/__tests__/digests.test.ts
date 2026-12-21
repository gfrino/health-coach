import { firstSentence } from '../digests';

describe('testo della notifica', () => {
  it('prima frase per la notifica, senza markdown', () => {
    expect(firstSentence('**Hai dormito 7 h 10.** Ottimo! Oggi punta a camminare.')).toBe(
      'Hai dormito 7 h 10.',
    );
    expect(firstSentence('a'.repeat(200)).length).toBe(150);
  });
});

describe('firstSentence con direttive del modello', () => {
  it('toglie :::writing{…} dalla notifica del mattino', () => {
    expect(
      firstSentence(
        ':::writing{variant="standard" id="62184"} You slept 7h 29m, and your recovery markers look better than usual this morning. Today…\n:::',
      ),
    ).toBe('You slept 7h 29m, and your recovery markers look better than usual this morning.');
  });
});
