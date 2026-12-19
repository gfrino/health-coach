import { diaryStatus, diaryStatusLine } from '../diaryStatus';

describe('stato del diario', () => {
  it('giorno passato: un pasto mancante rende la giornata incompleta', () => {
    const s = diaryStatus(
      [
        { meal: 'breakfast', accuracy: 'weighed' },
        { meal: 'lunch', accuracy: 'estimated' },
        { meal: 'lunch', accuracy: 'estimated' },
      ],
      null,
    );
    expect(s.logged).toEqual(['breakfast', 'lunch']);
    expect(s.missing).toEqual(['dinner']);
    expect(s.weighed).toBe(1);
    expect(s.estimated).toBe(2);
    expect(s.complete).toBe(false);
    expect(diaryStatusLine(s, false)).toContain('NOT LOGGED (unknown, not zero): dinner');
    expect(diaryStatusLine(s, false)).toContain('INCOMPLETE day');
  });

  it('pasto saltato o giornata segnata completa: la giornata conta', () => {
    const entries = [
      { meal: 'breakfast' as const, accuracy: 'estimated' as const },
      { meal: 'lunch' as const, accuracy: 'estimated' as const },
    ];
    expect(diaryStatus(entries, { complete: false, skipped: ['dinner'] }).complete).toBe(true);
    const marked = diaryStatus(entries, { complete: true, skipped: [] });
    expect(marked.complete).toBe(true);
    expect(marked.missing).toEqual(['dinner']);
  });

  it('oggi: i pasti non ancora dovuti non contano come mancanti', () => {
    const s = diaryStatus([{ meal: 'breakfast', accuracy: 'estimated' }], null, 13);
    expect(s.missing).toEqual([]);
    expect(s.upcoming).toEqual(['lunch', 'dinner']);
    expect(s.complete).toBe(false);
    expect(diaryStatusLine(s, true)).toContain('day in progress');
    expect(diaryStatus([], null, 16).missing).toEqual(['breakfast', 'lunch']);
  });

  it('giorno vuoto non è completo', () => {
    expect(diaryStatus([], null).complete).toBe(false);
  });
});
