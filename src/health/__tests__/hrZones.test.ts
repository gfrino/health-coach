import {
  ageFromBirthDate,
  maxHeartRateForAge,
  workoutHeartRate,
  zoneBounds,
  zoneOf,
} from '../hrZones';

describe('zone cardiache', () => {
  it('FC massima con Tanaka', () => {
    expect(maxHeartRateForAge(40)).toBe(180);
    expect(maxHeartRateForAge(null)).toBeNull();
  });

  it('età dalla data di nascita', () => {
    expect(ageFromBirthDate('1980-06-15', new Date('2026-12-19T12:00:00'))).toBe(46);
    expect(ageFromBirthDate(null, new Date())).toBeNull();
  });

  it('zona di un valore', () => {
    expect(zoneOf(80, 180)).toBe(0);
    expect(zoneOf(100, 180)).toBe(1);
    expect(zoneOf(120, 180)).toBe(2);
    expect(zoneOf(140, 180)).toBe(3);
    expect(zoneOf(150, 180)).toBe(4);
    expect(zoneOf(170, 180)).toBe(5);
    expect(zoneBounds(180)).toEqual([90, 108, 126, 144, 162]);
  });

  it('tempo nelle zone: ogni campione vale fino al successivo, massimo 60 s', () => {
    const start = 0;
    const samples = [
      // 10 minuti a 120 (Z2), un campione ogni 30 s
      ...Array.from({ length: 20 }, (_, i) => ({ at: start + i * 30_000, bpm: 120 })),
      // 5 minuti a 150 (Z4)
      ...Array.from({ length: 10 }, (_, i) => ({ at: start + 600_000 + i * 30_000, bpm: 150 })),
    ];
    const r = workoutHeartRate(samples, start, start + 900_000, 180)!;
    expect(r.zoneMin).toEqual([0, 10, 0, 5, 0]);
    expect(r.avgHr).toBe(130);
    expect(r.maxHr).toBe(150);
  });

  it('un buco senza dati non conta più di 60 s', () => {
    const samples = [
      { at: 0, bpm: 140 },
      { at: 60_000, bpm: 140 },
      { at: 3_600_000, bpm: 140 },
    ];
    const r = workoutHeartRate(samples, 0, 3_660_000, 180)!;
    expect(r.zoneMin[2]).toBe(3);
  });

  it('pochi campioni o età sconosciuta', () => {
    expect(workoutHeartRate([{ at: 0, bpm: 120 }], 0, 1000, 180)).toBeNull();
    const r = workoutHeartRate(
      [0, 1, 2].map((i) => ({ at: i * 1000, bpm: 120 })),
      0,
      3000,
      null,
    )!;
    expect(r.zoneMin).toEqual([0, 0, 0, 0, 0]);
    expect(r.avgHr).toBe(120);
  });
});
