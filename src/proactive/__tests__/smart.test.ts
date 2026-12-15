import { isSmartSkip, parseSmartNotification, slotFor, smartInstruction } from '../smart';

describe("notifiche scritte dall'AI", () => {
  const now = new Date('2026-11-29T17:20:00');

  it('istruzione: dati attuali, argomenti recenti da evitare, passi non per forza, domanda se mancano dati', () => {
    const text = smartInstruction({
      slot: 'evening',
      now,
      trigger: 'recovery signal: resting heart rate 4 bpm above my 30-day average',
      recent: [{ topic: 'activity', body: 'Oggi 3200 passi, di solito 8000.', at: now.getTime() }],
    });
    expect(text).toContain('[activity]');
    expect(text).toContain('Oggi 3200 passi');
    expect(text).toContain('Treat it as a hint');
    expect(text).toContain('Steps are only one option');
    expect(text).toContain('ask ONE smart, specific question');
    expect(text).toContain('Reply ONLY with JSON');
  });

  it('senza notifiche recenti lo dice', () => {
    expect(smartInstruction({ slot: 'morning', now, recent: [] })).toContain('- none');
  });

  it('legge il JSON anche dentro un blocco di codice e pulisce il markdown', () => {
    const n = parseSmartNotification(
      'Ecco:\n```json\n{"topic":"nutrition","title":"**Proteine**","body":"Ti mancano 40 g di proteine: la cena è l\'occasione giusta.","ask":"Cosa posso mangiare stasera per le proteine?"}\n```',
    );
    expect(n).toEqual({
      topic: 'nutrition',
      title: 'Proteine',
      body: "Ti mancano 40 g di proteine: la cena è l'occasione giusta.",
      ask: 'Cosa posso mangiare stasera per le proteine?',
    });
  });

  it('argomento sconosciuto diventa "question"; testo troppo lungo tagliato a parola', () => {
    const n = parseSmartNotification(
      JSON.stringify({
        topic: 'astrology',
        title: 'Un titolo decisamente troppo lungo per una notifica push',
        body: 'parola '.repeat(40),
        ask: 'Come sto?',
      }),
    )!;
    expect(n.topic).toBe('question');
    expect(n.title.length).toBeLessThanOrEqual(40);
    expect(n.body.length).toBeLessThanOrEqual(150);
    expect(n.body.endsWith('…')).toBe(true);
  });

  it('risposta inutilizzabile: null (resta il testo fisso)', () => {
    expect(parseSmartNotification('Non posso aiutarti.')).toBeNull();
    expect(parseSmartNotification('{"title":"Ok","body":"corto","ask":"x"}')).toBeNull();
    expect(parseSmartNotification('{rotto')).toBeNull();
  });

  it('fascia della giornata', () => {
    expect(slotFor(new Date('2026-11-29T08:00:00'))).toBe('morning');
    expect(slotFor(new Date('2026-11-29T14:00:00'))).toBe('afternoon');
    expect(slotFor(new Date('2026-11-29T19:00:00'))).toBe('evening');
  });

  it("l'AI può decidere di non disturbare, solo se le è permesso", () => {
    const now = new Date(2026, 8, 30, 15, 0);
    expect(smartInstruction({ slot: 'afternoon', now, recent: [], allowSkip: true })).toContain(
      '{"skip":true}',
    );
    expect(smartInstruction({ slot: 'afternoon', now, recent: [] })).not.toContain('"skip"');
    expect(isSmartSkip('```json\n{"skip": true}\n```')).toBe(true);
    expect(isSmartSkip('{"topic":"sleep","title":"x","body":"y","ask":"z"}')).toBe(false);
  });
});
