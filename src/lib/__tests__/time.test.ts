import { addDaysIso, addMinutes, checkDate, localIsoDate, toIsoDate, trendOf } from '../time';

describe('addMinutes', () => {
  it('somma e sottrae minuti con giro sulle 24 ore', () => {
    expect(addMinutes('20:30', 15)).toBe('20:45');
    expect(addMinutes('23:50', 15)).toBe('00:05');
    expect(addMinutes('00:00', -15)).toBe('23:45');
  });
});

describe('toIsoDate', () => {
  it('valida e formatta', () => {
    expect(toIsoDate('5', '3', '1980')).toBe('1980-03-05');
    expect(toIsoDate('31', '2', '1980')).toBeNull();
    expect(toIsoDate('1', '1', '80')).toBeNull();
    expect(toIsoDate('1', '1', '2999')).toBeNull();
  });

  it('accetta date future quando il limite lo permette (obiettivo di peso)', () => {
    const tomorrow = addDaysIso(localIsoDate(), 1);
    const bounds = { min: tomorrow, max: '2100-12-31' };
    expect(toIsoDate('10', '10', '2999', { max: '3000-01-01' })).toBe('2999-10-10');
    expect(checkDate('10', '10', String(new Date().getFullYear() + 1), bounds).error).toBeNull();
    expect(checkDate('1', '1', '2000', bounds).error).toBe('tooEarly');
    expect(checkDate('1', '1', '2999').error).toBe('tooLate');
    expect(checkDate('31', '2', '2030', bounds).error).toBe('invalid');
  });
});

describe('addDaysIso', () => {
  it('passa al mese e all’anno successivi', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2027-03-01', -1)).toBe('2027-02-28');
  });
});

describe('trendOf', () => {
  it.each([
    [110, 100, 'up'],
    [90, 100, 'down'],
    [102, 100, 'stable'],
    [null, 100, null],
    [5, 0, null],
  ])('%p vs %p → %p', (a7, a30, expected) => {
    expect(trendOf(a7, a30)).toBe(expected);
  });
});
