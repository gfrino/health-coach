import { readFileSync } from 'fs';
import { join } from 'path';

import { HORIZON, SUN_TOP, hillPath, stars, sunCenterY, sunriseProgress } from '../sunrise';

describe('alba della modalità vocale', () => {
  it('il sole parte nascosto, sale piano e si ferma', () => {
    expect(sunriseProgress(0)).toBe(0);
    expect(sunriseProgress(40)).toBe(1);
    expect(sunriseProgress(400)).toBe(1);
    // Veloce all'inizio, lento alla fine.
    expect(sunriseProgress(10)).toBeGreaterThan(0.25);
    expect(sunriseProgress(30) - sunriseProgress(20)).toBeLessThan(sunriseProgress(10));
  });

  it("all'apertura il sole è sotto l'orizzonte, a fine alba sopra le righe", () => {
    expect(sunCenterY(0, 800)).toBeGreaterThan(800 * HORIZON);
    expect(sunCenterY(1, 800)).toBeCloseTo(800 * SUN_TOP, 5);
  });

  it('le colline escono dai bordi e restano sotto il cielo', () => {
    for (const i of [0, 1, 2]) {
      const nums = hillPath(i, 390, 844)
        .split(/[MLZ ]+/)
        .filter(Boolean)
        .map(Number);
      const xs = nums.filter((_, k) => k % 2 === 0);
      const ys = nums.filter((_, k) => k % 2 === 1);
      expect(Math.min(...xs)).toBeLessThan(0);
      expect(Math.max(...xs)).toBeGreaterThan(390);
      expect(Math.min(...ys)).toBeGreaterThan(844 * (HORIZON - 0.05));
    }
  });

  it('le stelle stanno nel cielo alto', () => {
    const list = stars(390, 844);
    expect(list.length).toBeGreaterThan(10);
    expect(list.every((s) => s.x >= 0 && s.x <= 390 && s.y < 844 * HORIZON)).toBe(true);
  });
});

describe('worklet', () => {
  // Una costante del modulo come valore di default di un worklet non esiste sul thread
  // dell'interfaccia: l'app si chiudeva aprendo la modalità voce (1.61.1).
  it('nessuna costante del modulo nei valori di default dei worklet', () => {
    for (const file of ['../sunrise.ts', '../waves.ts']) {
      const src = readFileSync(join(__dirname, file), 'utf8');
      expect(src).not.toMatch(/\(([^)]*?)=\s*[A-Z][A-Z0-9_]+\s*[,)]/);
    }
    expect(sunriseProgress(20)).toBeGreaterThan(0);
  });
});
