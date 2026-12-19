import { CUMULATIVE_METRICS, type MetricType } from '@/sources/model';

/**
 * Regole uniche per i numeri "per giorno" e le loro medie: le usano la schermata Oggi, il
 * riepilogo da condividere, il contesto del coach (snapshot, insights, misure in più) e i suoi
 * strumenti. Così la stessa media è la stessa ovunque.
 *
 * 1. Una media su N giorni conta solo i giorni CON dati: un giorno senza dati non vale 0.
 * 2. La finestra è fatta di giorni di calendario completi: gli N giorni prima di oggi.
 *    Oggi è escluso perché è ancora in corso (i totali di passi e calorie sono parziali, e anche
 *    la frequenza a riposo o l'HRV di oggi possono cambiare).
 *    Eccezione: il sonno. La notte appartiene al giorno del risveglio ed è finita: quella con
 *    risveglio oggi è completa, quindi le finestre del sonno sono gli N giorni fino a oggi.
 * 3. Un valore mancante resta `null` (nell'interfaccia "—", per il coach "no data"), mai 0.
 */

export interface DayValue {
  /** Giorno locale YYYY-MM-DD. */
  day: string;
  value: number;
}

export interface WindowAverage {
  /** Media sui giorni con dati (null se nessuno). */
  avg: number | null;
  /** Giorni con dati nella finestra. */
  daysWithData: number;
  /** Lunghezza della finestra in giorni. */
  windowDays: number;
  /** Primo e ultimo giorno della finestra (compresi). */
  from: string;
  to: string;
}

/** Giorno locale YYYY-MM-DD spostato di `delta` giorni (a mezzogiorno: niente sorprese con l'ora legale). */
export function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + delta);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/** Le finestre comprendono oggi solo per il sonno (notte finita al risveglio). */
export function windowIncludesToday(type: string): boolean {
  return type === 'sleep';
}

/** Totale di oggi ancora in corso: passi, calorie, distanza… (non i valori campionati). */
export function isPartialToday(type: string, day: string, today: string): boolean {
  return day === today && CUMULATIVE_METRICS.has(type as MetricType);
}

/** Primo e ultimo giorno della finestra di `days` giorni per questo tipo. */
export function windowRange(
  type: string,
  today: string,
  days: number,
): { from: string; to: string } {
  const to = windowIncludesToday(type) ? today : shiftDay(today, -1);
  return { from: shiftDay(to, -(days - 1)), to };
}

/**
 * Inizio (ms, mezzanotte locale) del primo giorno da leggere dal DB per avere una finestra di
 * `days` giorni completi più oggi (per mostrare anche il valore di oggi).
 */
export function windowStartMs(now: Date, days: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d.getTime();
}

/** Media sui giorni con dati della finestra di `days` giorni (regole sopra). */
export function windowAverage(
  type: string,
  points: readonly DayValue[],
  today: string,
  days: number,
): WindowAverage {
  const { from, to } = windowRange(type, today, days);
  const inWindow = points.filter(
    (p) => p.day >= from && p.day <= to && p.value != null && Number.isFinite(p.value),
  );
  const avg = inWindow.length ? inWindow.reduce((a, p) => a + p.value, 0) / inWindow.length : null;
  return { avg, daysWithData: inWindow.length, windowDays: days, from, to };
}

/** Valore di un giorno, `null` se quel giorno non ha dati (mai 0). */
export function valueOn(points: readonly DayValue[], day: string): number | null {
  return points.find((p) => p.day === day)?.value ?? null;
}

/** Valori per una lista di giorni (per i grafici): `null` dove mancano. */
export function valuesFor(points: readonly DayValue[], days: readonly string[]): (number | null)[] {
  const map = new Map(points.map((p) => [p.day, p.value]));
  return days.map((d) => map.get(d) ?? null);
}

/** Gli ultimi `n` giorni fino a oggi compreso, dal più vecchio. */
export function lastDaysUntil(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => shiftDay(today, i - (n - 1)));
}
