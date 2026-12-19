import { audioLevelsFromStats } from '../realtime/openaiRealtime';
import { baseAmplitude, smoothLevel, syntheticSpeech, wavePath } from '../waves';

const points = (d: string) =>
  d
    .split(/[ML]/)
    .filter(Boolean)
    .map((p) => p.split(' ').map(Number) as [number, number]);

describe('onde della modalità vocale', () => {
  it('ogni riga va da bordo a bordo ed è ferma ai lati', () => {
    const pts = points(wavePath(4, 9, 300, 600, 1.3, 1, 1));
    expect(pts[0]?.[0]).toBe(0);
    expect(pts.at(-1)?.[0]).toBe(300);
    // Ai bordi la riga centrale resta a metà altezza, al centro si muove.
    expect(pts[0]?.[1]).toBeCloseTo(300, 0);
    expect(pts.at(-1)?.[1]).toBeCloseTo(300, 0);
    expect(pts.some(([, y]) => Math.abs(y - 300) > 10)).toBe(true);
  });

  it('più voce = onde più alte', () => {
    const height = (amp: number) => {
      const ys = points(wavePath(4, 9, 300, 600, 0.7, amp, 0)).map(([, y]) => y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(height(0.9)).toBeGreaterThan(height(0.1) * 3);
  });

  it('a riposo le onde si muovono meno che mentre il coach parla', () => {
    expect(baseAmplitude('idle')).toBeLessThan(baseAmplitude('listening'));
    expect(baseAmplitude('listening')).toBeLessThan(baseAmplitude('speaking'));
  });

  it('il livello sale subito e scende piano', () => {
    const up = smoothLevel(0, 1, 0.05);
    const down = 1 - smoothLevel(1, 0, 0.05);
    expect(up).toBeGreaterThan(down * 2);
    expect(smoothLevel(0.5, 2, 0.05)).toBeLessThanOrEqual(1);
  });

  it('il parlato simulato resta tra 0 e 1 e ha pause e sillabe', () => {
    const values = Array.from({ length: 260 }, (_, i) => syntheticSpeech(i / 100));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values)).toBeGreaterThan(0.8);
    expect(Math.min(...values)).toBeLessThan(0.3);
  });
});

describe('volumi dalle statistiche WebRTC', () => {
  it('microfono da media-source, coach da inbound-rtp audio', () => {
    const lv = audioLevelsFromStats([
      { type: 'media-source', kind: 'audio', audioLevel: 0.04 },
      { type: 'inbound-rtp', kind: 'audio', audioLevel: 0.25 },
      { type: 'inbound-rtp', kind: 'video', audioLevel: 0.9 },
      { type: 'transport' },
    ]);
    expect(lv?.mic).toBeCloseTo(0.32, 2);
    expect(lv?.coach).toBeCloseTo(0.8, 2);
  });

  it('senza dati di volume: null', () => {
    expect(audioLevelsFromStats([{ type: 'transport' }])).toBeNull();
  });
});

describe('valori non validi', () => {
  it('niente NaN nel percorso né nel livello', () => {
    const d = wavePath(1, 5, 300, NaN, NaN, NaN, Infinity);
    expect(d).not.toContain('NaN');
    expect(d).not.toContain('Infinity');
    expect(smoothLevel(NaN, NaN, NaN)).toBe(0);
  });
});
