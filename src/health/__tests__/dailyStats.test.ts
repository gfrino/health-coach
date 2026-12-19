import { extraMeasuresSection } from '@/coach/extraMeasuresText';
import { foodSection, type FoodContext } from '@/coach/context';
import { buildInsights } from '@/coach/insights';

import {
  isPartialToday,
  lastDaysUntil,
  shiftDay,
  valueOn,
  valuesFor,
  windowAverage,
  windowRange,
} from '../dailyStats';
import { provenanceFromRow, provenanceText } from '../provenance';

const today = '2026-12-19';
const d = (n: number) => shiftDay(today, -n);

describe('medie giornaliere comuni', () => {
  it('la finestra sono i 7 giorni completi prima di oggi (il sonno arriva a oggi)', () => {
    expect(windowRange('activeEnergy', today, 7)).toEqual({ from: d(7), to: d(1) });
    expect(windowRange('restingHeartRate', today, 7)).toEqual({ from: d(7), to: d(1) });
    expect(windowRange('sleep', today, 7)).toEqual({ from: d(6), to: today });
  });

  it('oggi parziale non abbassa la media delle calorie attive', () => {
    const points = [
      { day: d(3), value: 500 },
      { day: d(2), value: 600 },
      { day: d(1), value: 700 },
      { day: today, value: 120 }, // pomeriggio: parziale
    ];
    const w = windowAverage('activeEnergy', points, today, 7);
    expect(w.avg).toBe(600);
    expect(w.daysWithData).toBe(3);
  });

  it('un giorno senza dati non conta come zero', () => {
    const points = [
      { day: d(7), value: 8000 },
      { day: d(1), value: 10000 },
    ];
    // 2 giorni con dati su 7: media 9000, non (8000 + 10000) / 7.
    expect(windowAverage('steps', points, today, 7)).toMatchObject({
      avg: 9000,
      daysWithData: 2,
      windowDays: 7,
    });
    expect(windowAverage('steps', [], today, 7).avg).toBeNull();
  });

  it('i giorni fuori dalla finestra restano fuori (anche l’8° giorno)', () => {
    const points = [
      { day: d(8), value: 99999 },
      { day: d(1), value: 5000 },
    ];
    expect(windowAverage('steps', points, today, 7).avg).toBe(5000);
  });

  it('valori mancanti: null, mai 0', () => {
    const points = [{ day: d(1), value: 5000 }];
    expect(valueOn(points, today)).toBeNull();
    expect(valuesFor(points, lastDaysUntil(today, 3))).toEqual([null, 5000, null]);
  });

  it('solo i totali di oggi sono parziali', () => {
    expect(isPartialToday('steps', today, today)).toBe(true);
    expect(isPartialToday('activeEnergy', d(1), today)).toBe(false);
    expect(isPartialToday('weight', today, today)).toBe(false);
  });

  it('insights del coach e schermata Oggi danno la stessa media', () => {
    const points = [
      { day: d(10), value: 450 },
      { day: d(5), value: 500 },
      { day: d(2), value: 650 },
      { day: d(1), value: 650 },
      { day: today, value: 90 },
    ];
    const card = windowAverage('activeEnergy', points, today, 7).avg!;
    const lines = buildInsights({ today, activeEnergy: points }).lines.join(' ');
    expect(lines).toContain(`Active energy: ${Math.round(card)} kcal/day`);
    expect(lines).toContain('today so far 90 kcal (partial)');
  });
});

describe('dati mancanti per il coach', () => {
  it('misure in più: "no data" invece di "null", oggi segnato come parziale', () => {
    const text = extraMeasuresSection(
      [
        {
          type: 'water',
          unit: 'ml',
          daily: true,
          latest: 400,
          latestDay: today,
          latestPartial: true,
          avg7: null,
          avg30: null,
        },
      ],
      null,
    )!;
    expect(text).toContain('7-day avg: no data');
    expect(text).toContain('30-day avg: no data');
    expect(text).toContain('today so far 400 ml (partial)');
    expect(text).not.toContain('null');
  });

  it('diario vuoto: "nothing logged", non 0 kcal; valori tracciati non registrati', () => {
    const food = {
      today: [],
      todayTotals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      trackers: [{ id: 'caffeine', name: 'Caffeine', unit: 'mg' }],
      avg7: null,
      target: null,
    } as FoodContext;
    const text = foodSection(food, true)!;
    expect(text).toContain('nothing logged yet');
    expect(text).not.toContain('0 kcal');
    expect(text).toContain('Caffeine not logged yet');
  });
});

describe('provenienza', () => {
  it('Apple Watch e iPhone dai totali del giorno', () => {
    const p = provenanceFromRow('apple_health', {
      aggregate: 'day',
      devices: ['Apple Watch', 'iPhone', 'Apple Watch'],
    });
    expect(provenanceText(p)).toBe('Apple Watch + iPhone');
  });

  it('dispositivo dal tipo di prodotto, altrimenti la piattaforma', () => {
    expect(
      provenanceText(provenanceFromRow('apple_health', { origin: 'x', productType: 'Watch7,1' })),
    ).toBe('Apple Watch');
    expect(provenanceText(provenanceFromRow('apple_health', { aggregate: 'day' }))).toBe(
      'Apple Health',
    );
    expect(provenanceText(provenanceFromRow('health_connect', null))).toBe('Health Connect');
    expect(
      provenanceText(
        provenanceFromRow('health_connect', { origins: ['com.sec.android.app.shealth'] }),
      ),
    ).toBe('Samsung Health');
    expect(provenanceText(provenanceFromRow('manual', null))).toBe('entered by hand');
  });
});
