import { migrate } from '@/db/migrate';
import * as repo from '@/db/repositories/healthDataRepository';
import { createTestDb } from '@/test/nodeSqliteDb';

import { loadCycle, loadExtraMeasures } from '../extraMeasures';
import { extraMeasuresSection } from '../extraMeasuresText';

let mockSeq = 0;
jest.mock('@/db/ids', () => ({ newId: () => `id-${++mockSeq}` }));
jest.mock('@/db', () => ({ healthQueries: jest.requireActual('@/db/repositories/healthQueries') }));

const m = (type: string, day: number, value: number, unit: string) => {
  const t = new Date(2026, 8, day, 9).getTime();
  return {
    type,
    value,
    unit,
    startAt: t,
    endAt: t,
    source: 'apple_health',
    sourceId: `${type}-${day}-${mockSeq++}`,
  };
};

describe('altre misure', () => {
  it('ultimo valore e medie solo delle misure presenti; inizi del ciclo', async () => {
    const db = createTestDb();
    await migrate(db);
    await repo.upsertMetrics(db, [
      m('vo2max', 10, 40, 'ml/kg/min'),
      m('vo2max', 25, 42, 'ml/kg/min'),
      m('water', 28, 1000, 'ml'),
      m('water', 28, 500, 'ml'),
      m('water', 29, 2000, 'ml'),
      ...[2, 3, 4, 30].map((d) => m('menstrualFlow', d, 2, 'level')),
    ] as never);
    const now = new Date(2026, 8, 30, 12);
    const extras = await loadExtraMeasures(db, now);
    expect(extras.map((e) => e.type)).toEqual(['vo2max', 'water']);
    expect(extras[0]).toMatchObject({
      latest: 42,
      latestDay: '2026-09-25',
      daily: false,
      avg30: 41,
    });
    expect(extras[1]).toMatchObject({ latest: 2000, daily: true, avg7: 1750 });
    expect(await loadCycle(db, now)).toEqual({ lastStart: '2026-09-30', avgLength: 28 });
  });

  it('include il resto di Apple Salute con il nome per il coach', async () => {
    const db = createTestDb();
    await migrate(db);
    await repo.upsertMetrics(db, [
      m('exerciseTime', 28, 20, 'min'),
      m('exerciseTime', 28, 10, 'min'),
      m('exerciseTime', 29, 40, 'min'),
      m('symptomHeadache', 29, 2, 'level'),
      m('runningPower', 29, 250, 'W'),
    ] as never);
    const extras = await loadExtraMeasures(db, new Date(2026, 8, 30, 12));
    const byType = Object.fromEntries(extras.map((e) => [e.type, e]));
    expect(byType.exerciseTime).toMatchObject({ daily: true, latest: 40, avg7: 35 });
    expect(byType.symptomHeadache).toMatchObject({ daily: false, latest: 2 });
    expect(byType.runningPower).toMatchObject({ unit: 'W', latest: 250 });
    const text = extraMeasuresSection(extras, null)!;
    expect(text).toContain('Exercise minutes (Apple ring): 35 min/day');
    expect(text).toContain('Symptom: headache (0 none – 3 severe): 2 level');
  });
});

describe('grasso corporeo', () => {
  it('dice al coach che il grasso viscerale non esiste e di usare la % totale', () => {
    const s = extraMeasuresSection(
      [
        {
          type: 'bodyFat',
          unit: '%',
          daily: false,
          latest: 10.1,
          latestDay: '2026-12-19',
          avg7: 11.8,
          avg30: 11.9,
        },
      ],
      null,
    )!;
    expect(s).toContain('Body fat percentage (whole body): 10.1 % (2026-12-19), 30-day avg 11.9 %');
    expect(s).toContain('No health app records visceral fat');
    expect(extraMeasuresSection([], null)).toBeNull();
  });

  it("misure Withings rare: ultimo valore dell'anno anche oltre i 30 giorni", async () => {
    const db = createTestDb();
    await migrate(db);
    const old = new Date(2026, 4, 10, 9).getTime();
    await repo.upsertMetrics(db, [
      {
        type: 'vascularAge',
        value: 44,
        unit: 'years',
        startAt: old,
        endAt: old,
        source: 'withings',
        sourceId: 'va',
      },
      {
        type: 'visceralFat',
        value: 7.5,
        unit: 'index',
        startAt: old,
        endAt: old,
        source: 'withings',
        sourceId: 'vf',
      },
      m('bodyFat', 28, 18, '%'),
    ] as never);
    const extras = await loadExtraMeasures(db, new Date(2026, 8, 30, 12));
    const byType = Object.fromEntries(extras.map((e) => [e.type, e]));
    expect(byType.vascularAge).toMatchObject({ latest: 44, latestDay: '2026-05-10' });
    const text = extraMeasuresSection(extras, null)!;
    expect(text).toContain('Visceral fat index (Withings scale): 7.5 index (2026-05-10)');
    expect(text).not.toContain('No health app records visceral fat');
  });
});
