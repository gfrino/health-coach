import { getDefaultSettings } from '@/config/settingsSchema';

import {
  evaluateNotifications,
  expectedStepsShare,
  inQuietHours,
  pickNotification,
  type ProactiveInput,
} from '../rules';

const prefs = getDefaultSettings().proactivity; // proattivo, max 3/giorno, silenzio 22:00–07:30
const at = (h: number, m = 0, day = 30) => new Date(2026, 8, day, h, m); // 30/9/2026 = mercoledì

function input(now: Date, over: Partial<ProactiveInput> = {}): ProactiveInput {
  const nights = Array.from({ length: 10 }, (_, i) => ({
    day: `2026-09-${String(21 + i).padStart(2, '0')}`,
    asleepMin: 420,
    endAt: new Date(2026, 8, 21 + i, 6, 30).getTime(),
  }));
  return {
    now,
    today: '2026-09-30',
    nights,
    stepsToday: 8000,
    steps7: 9000,
    stepsPrev7: 8000,
    rhr7: 55,
    rhr30: 55,
    hrv7: 50,
    hrv30: 50,
    baselineDays: 30,
    prefs,
    sent: [],
    ...over,
  };
}

const kinds = (i: ProactiveInput) => evaluateNotifications(i).map((c) => c.kind);
const sentAt = (id: string, kind: string, d: Date) => ({ id, kind, sentAt: d.getTime() });

describe('notifiche guidate dai dati', () => {
  it('proattivo è il default, con al massimo 3 notifiche al giorno', () => {
    expect(prefs.mode).toBe('proactive');
    expect(prefs.maxNotificationsPerDay).toBe(3);
  });

  it('notte appena sincronizzata: riepilogo, solo nelle 3 ore dopo il risveglio', () => {
    const c = pickNotification(input(at(7, 45)));
    expect(c).toMatchObject({ id: 'morning:2026-09-30', kind: 'morning' });
    expect(c?.params.duration).toBe('7 h 00');
    expect(c?.params.variant).toBe('usual');
    expect(kinds(input(at(10)))).not.toContain('morning');
  });

  it('nessun orario fisso: senza cambiamenti nei dati nessuna notifica', () => {
    expect(pickNotification(input(at(20, 45)))).toBeNull();
    expect(pickNotification(input(at(12)))).toBeNull();
  });

  it('ore di silenzio e modalità passiva: nessuna notifica', () => {
    expect(inQuietHours(at(23), '22:00', '07:30')).toBe(true);
    expect(inQuietHours(at(7, 0), '22:00', '07:30')).toBe(true);
    expect(inQuietHours(at(12), '22:00', '07:30')).toBe(false);
    expect(pickNotification(input(at(7, 0)))).toBeNull();
    expect(evaluateNotifications(input(at(8), { prefs: { ...prefs, mode: 'passive' } }))).toEqual(
      [],
    );
  });

  it('budget giornaliero: rispetta il massimo scelto', () => {
    const low = { stepsToday: 1500 };
    const three = [
      sentAt('a', 'morning', at(7, 45)),
      sentAt('b', 'recovery', at(9)),
      sentAt('c', 'water', at(12)),
    ];
    expect(pickNotification(input(at(16), { ...low, sent: three }))).toBeNull();
    expect(pickNotification(input(at(16), { ...low, sent: three.slice(0, 1) }))?.kind).toBe(
      'activity',
    );
    const one = { ...prefs, maxNotificationsPerDay: 1 };
    expect(
      pickNotification(input(at(16), { ...low, prefs: one, sent: three.slice(0, 1) })),
    ).toBeNull();
  });

  it('almeno 3 ore tra due notifiche, 1 ora per gli avvisi importanti', () => {
    const low = { stepsToday: 1500 };
    const recent = [sentAt('a', 'morning', at(14, 30))];
    expect(pickNotification(input(at(16), { ...low, sent: recent }))).toBeNull();
    expect(pickNotification(input(at(17, 31), { ...low, sent: recent }))?.kind).toBe('activity');
    const urgent = { rhr7: 60, sent: [sentAt('a', 'morning', at(11))] };
    expect(pickNotification(input(at(12, 5), urgent))?.kind).toBe('recovery');
  });

  it("l'ultimo posto del giorno resta per un avviso importante fino alle 18", () => {
    const low = { stepsToday: 1500 };
    const two = [sentAt('a', 'morning', at(7, 45)), sentAt('b', 'recovery', at(10))];
    expect(pickNotification(input(at(16), { ...low, sent: two }))).toBeNull();
    expect(pickNotification(input(at(18, 30), { ...low, sent: two }))?.kind).toBe('activity');
  });

  it('id scartati (es. dall’AI) non vengono riproposti', () => {
    const i = input(at(16), { stepsToday: 1500 });
    expect(pickNotification(i, new Set(['activity:2026-09-30']))).toBeNull();
  });

  it('avvisi: debito di sonno e recupero peggiorato', () => {
    const shortNights = input(at(12, 30)).nights.map((n, i) =>
      i >= 6 ? { ...n, asleepMin: 320 } : n,
    );
    expect(kinds(input(at(12, 30), { nights: shortNights, rhr7: 60, rhr30: 55 }))).toEqual(
      expect.arrayContaining(['sleepDebt', 'recovery']),
    );
  });

  it('passi: indietro rispetto al proprio ritmo, oppure giornata da record', () => {
    expect(expectedStepsShare(14 * 60)).toBeCloseTo(0.5);
    expect(kinds(input(at(15), { stepsToday: 2000 }))).toContain('activity');
    expect(kinds(input(at(15), { stepsToday: 5000 }))).not.toContain('activity');
    expect(kinds(input(at(13), { stepsToday: 12500 }))).toContain('stepsWin');
  });

  it('acqua e proteine: solo per chi le registra, nelle ore utili', () => {
    const water = { waterTracked: true, waterTarget: 2000, waterToday: 500 };
    expect(kinds(input(at(15), water))).toContain('water');
    expect(kinds(input(at(15), { ...water, waterTracked: false }))).not.toContain('water');
    expect(kinds(input(at(11), water))).not.toContain('water');
    const food = { foodToday: { count: 3, protein: 40 }, proteinTarget: 110 };
    const p = evaluateNotifications(input(at(18), food)).find((c) => c.kind === 'protein');
    expect(p?.params.missing).toBe(70);
    expect(kinds(input(at(18), { ...food, foodToday: { count: 1, protein: 10 } }))).not.toContain(
      'protein',
    );
  });

  it('allenamento appena finito, nuova pesata con obiettivo, dati fermi', () => {
    const workout = {
      lastWorkout: { startAt: at(9).getTime(), durationMin: 45, activityType: 'running' },
    };
    expect(kinds(input(at(10, 30), workout))).toContain('workout');
    expect(kinds(input(at(14), workout))).not.toContain('workout');
    expect(kinds(input(at(11), { weighedToday: true, hasWeightGoal: true }))).toContain('weight');
    expect(kinds(input(at(11), { weighedToday: true, hasWeightGoal: false }))).not.toContain(
      'weight',
    );
    const stale = { lastDataAt: at(9, 0, 27).getTime() };
    expect(kinds(input(at(11), stale))).toContain('dataGap');
  });

  it('domenica dal tardo pomeriggio: riepilogo settimanale', () => {
    const sunday = new Date(2026, 9, 4, 18, 0);
    const c = evaluateNotifications(input(sunday, { today: '2026-10-04' })).find(
      (x) => x.kind === 'weekly',
    );
    expect(c?.id).toBe('weekly:2026-W40');
  });
});
