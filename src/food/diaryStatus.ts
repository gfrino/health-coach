import {
  type FoodAccuracy,
  type FoodDayMeta,
  type FoodMeal,
  MAIN_MEALS,
} from '@/db/repositories/foodRepository';

/**
 * Quanto è completo e preciso il diario di un giorno. Serve a non leggere un diario a metà
 * come "ha mangiato poco": un pasto senza voci è "non registrato", non "zero calorie".
 */
export interface DiaryStatus {
  /** Pasti principali con almeno una voce. */
  logged: FoodMeal[];
  /** Pasti principali segnati come saltati (non mangiati). */
  skipped: FoodMeal[];
  /** Pasti principali senza voci e non saltati. */
  missing: FoodMeal[];
  /** Per oggi: pasti mancanti la cui ora non è ancora passata (non contano come mancanti). */
  upcoming: FoodMeal[];
  weighed: number;
  estimated: number;
  /** L'utente ha segnato di aver registrato tutto. */
  markedComplete: boolean;
  /**
   * Giornata utilizzabile per giudicare calorie e proteine: segnata completa, oppure (giorno
   * passato) con tutti i pasti principali registrati o saltati.
   */
  complete: boolean;
}

/** Ora (locale) dopo cui un pasto principale non registrato conta come mancante. */
const MEAL_DEADLINE: Record<(typeof MAIN_MEALS)[number], number> = {
  breakfast: 11,
  lunch: 15,
  dinner: 22,
};

export function diaryStatus(
  entries: { meal: FoodMeal; accuracy: FoodAccuracy }[],
  meta: Pick<FoodDayMeta, 'complete' | 'skipped'> | null,
  /** Ora locale (0–23) se il giorno è oggi; assente per i giorni passati. */
  todayHour?: number,
): DiaryStatus {
  const withEntries = new Set(entries.map((e) => e.meal));
  const skippedSet = new Set(meta?.skipped ?? []);
  const logged: FoodMeal[] = [];
  const skipped: FoodMeal[] = [];
  const missing: FoodMeal[] = [];
  const upcoming: FoodMeal[] = [];
  for (const m of MAIN_MEALS) {
    if (withEntries.has(m)) logged.push(m);
    else if (skippedSet.has(m)) skipped.push(m);
    else if (todayHour != null && todayHour < MEAL_DEADLINE[m]) upcoming.push(m);
    else missing.push(m);
  }
  const weighed = entries.filter((e) => e.accuracy === 'weighed').length;
  const markedComplete = !!meta?.complete;
  return {
    logged,
    skipped,
    missing,
    upcoming,
    weighed,
    estimated: entries.length - weighed,
    markedComplete,
    complete: markedComplete || (todayHour == null && missing.length === 0 && entries.length > 0),
  };
}

const MEAL_EN: Record<FoodMeal, string> = {
  breakfast: 'breakfast',
  lunch: 'lunch',
  dinner: 'dinner',
  snack: 'snack',
};

/** Riga per il prompt del coach (in inglese, come il resto del contesto). */
export function diaryStatusLine(s: DiaryStatus, isToday: boolean): string {
  const parts: string[] = [];
  if (s.logged.length) parts.push(`logged: ${s.logged.map((m) => MEAL_EN[m]).join(', ')}`);
  if (s.skipped.length)
    parts.push(`skipped by the user (not eaten): ${s.skipped.map((m) => MEAL_EN[m]).join(', ')}`);
  if (s.missing.length)
    parts.push(`NOT LOGGED (unknown, not zero): ${s.missing.map((m) => MEAL_EN[m]).join(', ')}`);
  if (s.upcoming.length) parts.push(`not yet due: ${s.upcoming.map((m) => MEAL_EN[m]).join(', ')}`);
  const n = s.weighed + s.estimated;
  if (n) parts.push(`${s.weighed} of ${n} entries weighed, ${s.estimated} estimated`);
  parts.push(
    s.markedComplete
      ? 'the user marked the day complete'
      : s.complete
        ? 'all main meals logged or skipped'
        : isToday
          ? 'day in progress'
          : 'INCOMPLETE day: do not judge intake from its totals',
  );
  return parts.join('; ');
}
