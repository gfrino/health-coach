/* eslint-disable import/first -- i mock devono precedere gli import */
jest.mock('@/db/ids', () => {
  let n = 0;
  return { newId: () => `id-${++n}` };
});
const mockRequest = jest.fn();
let mockConnected = true;
jest.mock('../api', () => ({ withingsRequest: (...a: unknown[]) => mockRequest(...a) }));
jest.mock('../auth', () => ({
  isWithingsConnected: async () => mockConnected,
  WithingsAuthError: class extends Error {},
}));

import { migrate } from '@/db/migrate';
import * as repo from '@/db/repositories/healthDataRepository';
import { createTestDb } from '@/test/nodeSqliteDb';

import { normalizeMeasureGroups, normalizeSleepSummaries } from '../normalize';
import { removePlatformDuplicates, resetWithingsSync, syncWithings } from '../sync';

const T = 1_797_700_000; // secondi
const NOW = (T + 3600) * 1000;

async function setup() {
  const db = createTestDb();
  await migrate(db);
  return db;
}

const measures = {
  updatetime: T + 100,
  measuregrps: [
    {
      grpid: 1,
      date: T,
      category: 1,
      measures: [
        { value: 7750, type: 1, unit: -2 },
        { value: 104, type: 6, unit: -1 },
        { value: 62, type: 91, unit: -1 },
        { value: 999, type: 999, unit: 0 },
      ],
    },
    { grpid: 2, date: T, category: 2, measures: [{ value: 7000, type: 1, unit: -2 }] },
  ],
  more: 0,
};

const sleep = {
  series: [
    {
      startdate: T - 8 * 3600,
      enddate: T - 600,
      data: { total_sleep_time: 25740, total_timeinbed: 27000, sleep_score: 73 },
    },
  ],
  more: false,
};

beforeEach(() => {
  mockRequest.mockReset();
  mockConnected = true;
});

describe('normalizzazione Withings', () => {
  it('converte value × 10^unit, salta obiettivi e tipi sconosciuti', () => {
    const rows = normalizeMeasureGroups(measures.measuregrps);
    expect(rows.map((r) => [r.type, r.value, r.unit, r.sourceId])).toEqual([
      ['weight', 77.5, 'kg', '1:1'],
      ['bodyFat', 10.4, '%', '1:6'],
      ['pulseWaveVelocity', 6.2, 'm/s', '1:91'],
    ]);
    expect(rows[0]!.source).toBe('withings');
  });

  it('età vascolare (155), grasso viscerale, Nerve Health Score e U-Scan', () => {
    const rows = normalizeMeasureGroups([
      {
        grpid: 9,
        date: T,
        measures: [
          { value: 45, type: 155, unit: 0 },
          { value: 85, type: 170, unit: -1 },
          { value: 72, type: 167, unit: 0 },
          { value: 65, type: 147, unit: -1 },
        ],
      },
    ]);
    expect(rows.map((r) => [r.type, r.value])).toEqual([
      ['vascularAge', 45],
      ['visceralFat', 8.5],
      ['nerveHealthScore', 72],
      ['urinePh', 6.5],
    ]);
  });

  it('una notte dal riepilogo del sonno', () => {
    const [s] = normalizeSleepSummaries(sleep.series);
    expect(s).toMatchObject({ asleepS: 25740, inBedS: 27000, stages: [], source: 'withings' });
  });
});

describe('sincronizzazione Withings', () => {
  it('importa misure, sonno e punteggio; poi rispetta il limite di 10 minuti', async () => {
    const db = await setup();
    mockRequest.mockImplementation(async (path: string) =>
      path === '/measure' ? measures : sleep,
    );
    const report = await syncWithings(db, { now: NOW });
    expect(report?.upserted).toBe(3 + 1 + 1);
    expect(await repo.latestMetric(db, 'weight')).toEqual({ value: 77.5, at: T * 1000 });
    expect(await repo.latestMetric(db, 'sleepScore')).toMatchObject({ value: 73 });
    const nights = await repo.nightsBetween(db, 0, NOW + 1);
    expect(nights[0]?.asleepMin).toBe(429);
    // Primo import: tutto lo storico (né startdate né lastupdate), poi lastupdate salvato.
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ action: 'getmeas' });
    expect(mockRequest.mock.calls[0][1].startdate).toBeUndefined();
    expect(mockRequest.mock.calls[0][1].lastupdate).toBeUndefined();

    mockRequest.mockClear();
    expect(await syncWithings(db, { now: NOW + 60_000 })).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();

    await syncWithings(db, { now: NOW + 11 * 60_000 });
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ lastupdate: T + 100 });
  });

  it('con un anchor di una versione vecchia rilegge tutto lo storico (nuovi tipi di misura)', async () => {
    const db = await setup();
    await repo.setSyncState(db, 'withings', 'measures', {
      anchor: String(T),
      lastSyncedAt: NOW - 3600_000,
      lastError: null,
    });
    mockRequest.mockImplementation(async (path: string) =>
      path === '/measure' ? measures : sleep,
    );
    await syncWithings(db, { now: NOW });
    expect(mockRequest.mock.calls[0][1].lastupdate).toBeUndefined();
    expect(mockRequest.mock.calls[0][1].meastypes).toContain('170');
  });

  it('non fa nulla se Withings non è collegato', async () => {
    mockConnected = false;
    expect(await syncWithings(await setup(), { now: NOW })).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it("toglie i doppioni arrivati da Apple Salute tramite l'app Withings", async () => {
    const db = await setup();
    const base = { unit: 'kg', type: 'weight' as const, value: 77.5 };
    await repo.upsertMetrics(db, [
      { ...base, startAt: T * 1000, endAt: T * 1000, source: 'withings', sourceId: '1:1' },
      // doppione (stessa pesata, 30 s dopo, origine app Withings)
      {
        ...base,
        startAt: T * 1000 + 30_000,
        endAt: T * 1000 + 30_000,
        source: 'apple_health',
        sourceId: 'hk1',
        metadata: { origin: 'com.withings.wiscale2', originName: 'Health Mate' },
      },
      // pesata a mano in Apple Salute: resta
      {
        ...base,
        startAt: T * 1000 + 20_000,
        endAt: T * 1000 + 20_000,
        source: 'apple_health',
        sourceId: 'hk2',
        metadata: { origin: 'com.apple.Health', originName: 'Salute' },
      },
      // altra pesata Withings senza copia diretta: resta
      {
        ...base,
        startAt: T * 1000 - 86_400_000,
        endAt: T * 1000 - 86_400_000,
        source: 'apple_health',
        sourceId: 'hk3',
        metadata: { origin: 'com.withings.wiscale2' },
      },
    ]);
    expect(await removePlatformDuplicates(db)).toBe(1);
    const left = await db.getAllAsync<{ source_id: string }>(
      "SELECT source_id FROM metrics WHERE type = 'weight' ORDER BY source_id",
      [],
    );
    expect(left.map((r) => r.source_id)).toEqual(['1:1', 'hk2', 'hk3']);
  });

  it('scollegando si azzera lo stato ma i dati restano', async () => {
    const db = await setup();
    mockRequest.mockImplementation(async (path: string) =>
      path === '/measure' ? measures : sleep,
    );
    await syncWithings(db, { now: NOW });
    await resetWithingsSync(db);
    expect(await repo.lastSyncAt(db, 'withings')).toBeNull();
    expect(await repo.latestMetric(db, 'weight')).not.toBeNull();
  });
});
