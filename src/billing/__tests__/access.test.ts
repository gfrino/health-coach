import { computeAccess, TRIAL_DAYS } from '../access';

const DAY = 24 * 60 * 60 * 1000;
const start = new Date(2026, 11, 15, 10, 0).getTime();

describe('prova di 15 giorni, poi acquisto una tantum', () => {
  it('durante la prova il coach è attivo e mostra i giorni rimasti', () => {
    expect(
      computeAccess({ trialStartedAt: start, purchased: false, grandfathered: false, now: start }),
    ).toEqual({
      status: 'trial',
      daysLeft: TRIAL_DAYS,
      hasAccess: true,
    });
    const day14 = computeAccess({
      trialStartedAt: start,
      purchased: false,
      grandfathered: false,
      now: start + 14 * DAY + 1,
    });
    expect(day14).toMatchObject({ status: 'trial', daysLeft: 1 });
  });

  it('dopo 15 giorni senza acquisto il coach si blocca', () => {
    expect(
      computeAccess({
        trialStartedAt: start,
        purchased: false,
        grandfathered: false,
        now: start + 15 * DAY,
      }),
    ).toEqual({ status: 'expired', daysLeft: 0, hasAccess: false });
  });

  it('acquisto e utenti di prima del pagamento: sempre attivo', () => {
    const late = start + 100 * DAY;
    expect(
      computeAccess({ trialStartedAt: start, purchased: true, grandfathered: false, now: late })
        .hasAccess,
    ).toBe(true);
    expect(
      computeAccess({ trialStartedAt: null, purchased: false, grandfathered: true, now: late }),
    ).toMatchObject({
      status: 'grandfathered',
      hasAccess: true,
    });
  });
});
