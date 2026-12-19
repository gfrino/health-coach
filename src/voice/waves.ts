/**
 * Onde della modalità vocale: righe orizzontali chiare che ondeggiano con la voce davanti
 * all'alba (vedi sunrise.ts). Solo matematica (worklet), così il disegno gira sul thread
 * dell'interfaccia e si può testare senza telefono.
 */

/** Stato visivo delle onde (lo stato della conversazione, ridotto a ciò che cambia il disegno). */
export type WaveMode = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

/** Colori della luce del mattino: crema, oro, menta pallida, albicocca, azzurro. */
export const WAVE_COLORS = ['#FFFAE6', '#FFECB4', '#E6FFEC', '#FFD6AA', '#DCF0FF'] as const;

export const WAVE_LINES = WAVE_COLORS.length;

/** Quanto si muovono le onde in ogni stato, anche senza audio (respiro di fondo). */
export function baseAmplitude(mode: WaveMode): number {
  'worklet';
  switch (mode) {
    case 'speaking':
      return 0.22;
    case 'listening':
      return 0.14;
    case 'thinking':
      return 0.1;
    case 'connecting':
      return 0.07;
    default:
      return 0.04;
  }
}

/** Velocità dello scorrimento (radianti al secondo, accumulata nella fase): lento a riposo, vivo mentre parla. */
export function waveSpeed(mode: WaveMode): number {
  'worklet';
  switch (mode) {
    case 'speaking':
      return 2.4;
    case 'listening':
      return 1.5;
    case 'thinking':
      return 0.9;
    default:
      return 0.6;
  }
}

/**
 * Livello audio levigato: sale subito (si vede ogni sillaba) e scende piano (niente scatti).
 * `dt` in secondi.
 */
export function smoothLevel(current: number, target: number, dt: number): number {
  'worklet';
  if (!Number.isFinite(current)) current = 0;
  if (!Number.isFinite(dt)) dt = 0;
  const t = Number.isFinite(target) ? Math.max(0, Math.min(1, target)) : 0;
  const rate = t > current ? 18 : 4;
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  return current + (t - current) * k;
}

/**
 * Parlato simulato quando il telefono non dà il volume (voce del telefono): sillabe a intervalli
 * irregolari ma ripetibili, con una piccola pausa ogni tanto. `t` in secondi, risultato 0…1.
 */
export function syntheticSpeech(t: number): number {
  'worklet';
  const cycle = 2.6;
  const syllables = [0, 0.22, 0.4, 0.66, 0.9, 1.2, 1.58, 1.82, 2.04, 2.3];
  const strength = [0.8, 0.55, 1, 0.7, 0.9, 0.45, 0.95, 0.6, 0.85, 0.5];
  const local = t - Math.floor(t / cycle) * cycle;
  let env = 0;
  for (let i = 0; i < syllables.length; i++) {
    let d = local - (syllables[i] ?? 0);
    if (d < 0) d += cycle;
    // Attacco rapido, rilascio più lento: la forma di una sillaba.
    const v = d < 0.05 ? d / 0.05 : Math.exp(-(d - 0.05) * 9);
    env = Math.max(env, (strength[i] ?? 0) * v);
  }
  return Math.max(0, Math.min(1, env));
}

/**
 * Percorso SVG di una riga: orizzontale da bordo a bordo, ferma ai lati e mossa al centro.
 * - `index`/`count`: quale riga, per distanziarle e sfasarle;
 * - `phase`: fase accumulata (velocità × tempo); `amp`: ampiezza 0…1 (stato + voce);
 *   `level`: voce 0…1 (allarga il fascio);
 * - `center`: altezza del fascio, frazione dell'altezza (0.5 = a metà).
 */
export function wavePath(
  index: number,
  count: number,
  width: number,
  height: number,
  phase: number,
  amp: number,
  level: number,
  center = 0.5,
): string {
  'worklet';
  // Un NaN nel percorso fa chiudere l'app (il disegno nativo non lo accetta): valori sicuri.
  const ok = (v: number, fallback = 0) => (Number.isFinite(v) ? v : fallback);
  width = Math.max(0, ok(width));
  height = Math.max(0, ok(height));
  phase = ok(phase);
  amp = Math.max(0, Math.min(1, ok(amp)));
  level = Math.max(0, Math.min(1, ok(level)));
  center = ok(center, 0.5);
  const cy = height * center;
  // Righe raccolte in un fascio che si apre quando la voce è forte.
  const spread = height * (0.035 + 0.05 * level);
  const offset = (index - (count - 1) / 2) * spread * 0.5;
  const maxA = height * 0.2 * amp;
  const f1 = 1.4 + (index % 3) * 0.45;
  const f2 = 2.9 + (index % 4) * 0.6;
  const p1 = index * 0.9;
  const p2 = index * 1.7;
  const dir = index % 2 === 0 ? 1 : -0.8;
  const steps = 48;
  let d = '';
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    const x = u * width;
    // Inviluppo: zero ai bordi, pieno al centro.
    const env = Math.pow(Math.sin(Math.PI * u), 1.6);
    const wave =
      Math.sin(2 * Math.PI * f1 * u + phase * dir + p1) * 0.65 +
      Math.sin(2 * Math.PI * f2 * u - phase * 1.3 + p2) * 0.35;
    const y = cy + offset * (0.4 + 0.6 * env) + wave * maxA * env;
    d += `${s === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}
