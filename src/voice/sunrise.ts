/**
 * Alba della modalità vocale: il sole sorge lentamente dietro colline sfumate mentre si parla.
 * Solo matematica e colori, così si può testare senza telefono.
 */

/** Secondi che il sole impiega a sorgere dall'apertura della conversazione. */
export const RISE_SECONDS = 40;

/** Orizzonte: dove finisce il cielo e iniziano le colline (frazione dell'altezza). */
export const HORIZON = 0.6;

/** Dove si ferma il sole a fine alba (frazione dell'altezza), poco sopra le righe della voce. */
export const SUN_TOP = 0.32;

/** Avanzamento dell'alba 0…1 dopo `t` secondi: veloce all'inizio, rallenta mentre sale. */
export function sunriseProgress(t: number, riseSeconds?: number): number {
  'worklet';
  // Niente costanti del modulo nei valori di default: nel worklet (thread dell'interfaccia) non
  // esistono e l'app si chiudeva ("Property 'RISE_SECONDS' doesn't exist"). Nel corpo sì.
  const rise = riseSeconds ?? RISE_SECONDS;
  const k = Math.max(0, Math.min(1, t / rise));
  return 1 - Math.pow(1 - k, 3);
}

/** Centro del sole in punti: parte nascosto sotto l'orizzonte e sale fino a `SUN_TOP`. */
export function sunCenterY(progress: number, height: number): number {
  'worklet';
  const start = height * HORIZON + height * 0.085;
  const end = height * SUN_TOP;
  return start + (end - start) * progress;
}

/** Cielo di notte (all'apertura) e del mattino (a fine alba): in mezzo si dissolvono. */
export const SKY_NIGHT = ['#141A33', '#4A3557', '#B5644E'] as const;
export const SKY_DAY = ['#3B4E78', '#C9839A', '#F6C58E'] as const;

/** Colline dalla più lontana alla più vicina, nei colori del cielo attorno al sole. */
export const HILLS_NIGHT = ['#C98A78', '#8E5868', '#3E2838'] as const;
export const HILLS_DAY = ['#F4BE98', '#D9927F', '#7A4A55'] as const;

/** Forma delle tre colline: distanza dall'orizzonte, altezza delle gobbe, frequenza, fase. */
export const HILL_SHAPES = [
  { base: 0.01, amp: 0.017, freq: 1.6, phase: 0.4 },
  { base: 0.047, amp: 0.026, freq: 1.2, phase: 2.1 },
  { base: 0.107, amp: 0.031, freq: 0.9, phase: 4.0 },
] as const;

/**
 * Percorso SVG di una collina: bordo morbido da un lato all'altro, poi chiuso sotto lo schermo.
 * Esce un po' dai bordi, così la sfocatura non lascia aloni ai lati.
 */
export function hillPath(index: number, width: number, height: number): string {
  const shape = HILL_SHAPES[index] ?? HILL_SHAPES[0];
  const base = height * (HORIZON + shape.base);
  const amp = height * shape.amp;
  const pad = 30;
  let d = `M${-pad} ${height + pad}`;
  const steps = 40;
  for (let s = 0; s <= steps; s++) {
    const x = -pad + ((width + 2 * pad) * s) / steps;
    const u = x / width;
    const y =
      base -
      amp *
        (0.6 * Math.sin(u * Math.PI * shape.freq + shape.phase) +
          0.4 * Math.sin(u * Math.PI * shape.freq * 2.3 + shape.phase * 1.7));
    d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d} L${width + pad} ${height + pad} Z`;
}

/** Stelle fisse (posizioni ripetibili) nella parte alta del cielo, visibili solo di notte. */
export function stars(width: number, height: number, count = 34): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => ({
    x: (i * 97.3) % width,
    y: (i * 53.7) % (height * HORIZON * 0.55),
  }));
}
