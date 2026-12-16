/** Funzioni pure su date, orari e trend (senza dipendenze native: testabili). */

/** Aggiunge minuti a un orario "HH:MM" (con giro sulle 24 ore). */
export function addMinutes(time: string, delta: number): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const total = (((h * 60 + m + delta) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Data locale come "YYYY-MM-DD" (non UTC: a mezzanotte in Svizzera UTC è ancora ieri). */
export function localIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** "YYYY-MM-DD" → Date locale a mezzogiorno (evita salti di giorno con l'ora legale). */
export function isoToLocalDate(iso: string): Date {
  const [y = 1970, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** Aggiunge giorni a una data "YYYY-MM-DD". */
export function addDaysIso(iso: string, days: number): string {
  const date = isoToLocalDate(iso);
  date.setDate(date.getDate() + days);
  return localIsoDate(date);
}

export interface DateBounds {
  /** "YYYY-MM-DD" incluso; predefinito 1900-01-01. */
  min?: string;
  /** "YYYY-MM-DD" incluso; predefinito oggi (date di nascita, diario, referti). */
  max?: string;
}

export type DateCheck =
  { iso: string; error: null } | { iso: null; error: 'invalid' | 'tooEarly' | 'tooLate' };

/** Valida giorno/mese/anno e i limiti: dice anche perché la data non va bene. */
export function checkDate(d: string, m: string, y: string, bounds: DateBounds = {}): DateCheck {
  const day = Number(d);
  const month = Number(m);
  const year = Number(y);
  if (!day || !month || y.length !== 4) return { iso: null, error: 'invalid' };
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return { iso: null, error: 'invalid' };
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  // Le stringhe "YYYY-MM-DD" si confrontano correttamente in ordine alfabetico.
  if (iso < (bounds.min ?? '1900-01-01')) return { iso: null, error: 'tooEarly' };
  if (iso > (bounds.max ?? localIsoDate())) return { iso: null, error: 'tooLate' };
  return { iso, error: null };
}

export function toIsoDate(d: string, m: string, y: string, bounds?: DateBounds): string | null {
  return checkDate(d, m, y, bounds).iso;
}

export function trendOf(
  avg7: number | null,
  avg30: number | null,
): 'up' | 'down' | 'stable' | null {
  if (avg7 == null || avg30 == null || avg30 === 0) return null;
  const delta = (avg7 - avg30) / Math.abs(avg30);
  if (delta > 0.05) return 'up';
  if (delta < -0.05) return 'down';
  return 'stable';
}

/** "HH:MM" valido o null. */
export function parseTime(h: string, m: string): string | null {
  if (!/^\d{1,2}$/.test(h) || !/^\d{1,2}$/.test(m)) return null;
  const hh = Number(h);
  const mm = Number(m);
  if (hh > 23 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
