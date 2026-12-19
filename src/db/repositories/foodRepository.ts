import { cleanExtras, sumExtras } from '@/food/trackers';
import { localIsoDate } from '@/lib/dates';

import { newId } from '../ids';
import type { Db } from '../types';

/**
 * Diario alimentare: una riga per alimento mangiato, con calorie e macronutrienti (stime).
 * Scritto dall'utente nella scheda Cibo o dal coach in chat. Solo sul telefono, nel DB cifrato
 * (e, se l'utente lo vuole, anche in Apple Salute: vedi src/food/healthWrite.ts).
 */

export const FOOD_MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type FoodMeal = (typeof FOOD_MEALS)[number];

/** Quanto è precisa la quantità: pesata o stimata (foto, descrizione, porzione a occhio). */
export const FOOD_ACCURACY = ['weighed', 'estimated'] as const;
export type FoodAccuracy = (typeof FOOD_ACCURACY)[number];

export const asFoodAccuracy = (v: unknown): FoodAccuracy =>
  v === 'weighed' ? 'weighed' : 'estimated';

export interface FoodEntry {
  id: string;
  /** Giorno locale YYYY-MM-DD. */
  day: string;
  eatenAt: number;
  meal: FoodMeal;
  name: string;
  quantity: string | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  sugar: number | null;
  saturatedFat: number | null;
  /** Milligrammi. */
  sodium: number | null;
  /** Valori in più tracciati dall'utente ({ fructose: 12, caffeine: 80 }). */
  extras: Record<string, number> | null;
  source: 'user' | 'coach';
  /** Pesata o stimata (le voci senza indicazione contano come stimate). */
  accuracy: FoodAccuracy;
  recipeId: string | null;
  /** Id dei campioni scritti in Apple Salute, per tipo. */
  healthSamples: Record<string, string> | null;
  createdAt: number;
  updatedAt: number;
}

export interface FoodInput {
  name: string;
  meal?: FoodMeal;
  eatenAt?: number;
  quantity?: string | null;
  calories?: number | null;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  fiber?: number | null;
  sugar?: number | null;
  saturatedFat?: number | null;
  sodium?: number | null;
  extras?: Record<string, number> | null;
  recipeId?: string | null;
  /** Default alla creazione: stimata. In modifica, se assente, resta com'era. */
  accuracy?: FoodAccuracy;
}

export interface FoodTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  saturatedFat: number;
  sodium: number;
  /** Somme dei valori in più tracciati. */
  extras: Record<string, number>;
  count: number;
}

interface Row {
  id: string;
  day: string;
  eaten_at: number;
  meal: string;
  name: string;
  quantity: string | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  sugar: number | null;
  saturated_fat: number | null;
  sodium: number | null;
  extras: string | null;
  source: string;
  accuracy: string | null;
  recipe_id: string | null;
  health_samples: string | null;
  created_at: number;
  updated_at: number;
}

export const asFoodMeal = (v: unknown): FoodMeal =>
  FOOD_MEALS.includes(v as FoodMeal) ? (v as FoodMeal) : 'snack';

/** Pasto più probabile dall'ora (quando né l'utente né il coach lo indicano). */
export function mealForTime(d: Date): FoodMeal {
  const h = d.getHours();
  if (h >= 5 && h < 11) return 'breakfast';
  if (h >= 11 && h < 15) return 'lunch';
  if (h >= 18 && h < 23) return 'dinner';
  return 'snack';
}

/** Numero non negativo e plausibile, arrotondato (calorie all'unità, grammi al decimo). */
const amount = (v: unknown, max: number, decimals: number): number | null => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  const f = 10 ** decimals;
  return Math.round(Math.min(v, max) * f) / f;
};

const samples = (raw: string | null): Record<string, string> | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, string>) : null;
  } catch {
    return null;
  }
};

const parseJson = (raw: string | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

const toEntry = (r: Row): FoodEntry => ({
  id: r.id,
  day: r.day,
  eatenAt: r.eaten_at,
  meal: asFoodMeal(r.meal),
  name: r.name,
  quantity: r.quantity,
  calories: r.calories,
  protein: r.protein,
  carbs: r.carbs,
  fat: r.fat,
  fiber: r.fiber,
  sugar: r.sugar,
  saturatedFat: r.saturated_fat,
  sodium: r.sodium,
  extras: cleanExtras(parseJson(r.extras)),
  source: r.source === 'coach' ? 'coach' : 'user',
  accuracy: asFoodAccuracy(r.accuracy),
  recipeId: r.recipe_id,
  healthSamples: samples(r.health_samples),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function clean(input: FoodInput) {
  return {
    name: input.name.trim().slice(0, 120),
    quantity: input.quantity?.trim().slice(0, 60) || null,
    calories: amount(input.calories, 10000, 0),
    protein: amount(input.protein, 1000, 1),
    carbs: amount(input.carbs, 1000, 1),
    fat: amount(input.fat, 1000, 1),
    fiber: amount(input.fiber, 300, 1),
    sugar: amount(input.sugar, 1000, 1),
    saturatedFat: amount(input.saturatedFat, 500, 1),
    sodium: amount(input.sodium, 50000, 0),
    extras: cleanExtras(input.extras),
  };
}

export async function createEntry(
  db: Db,
  input: FoodInput,
  source: 'user' | 'coach' = 'user',
): Promise<string> {
  const c = clean(input);
  if (!c.name) throw new Error('food name required');
  const now = Date.now();
  const eatenAt = input.eatenAt ?? now;
  const id = newId();
  await db.runAsync(
    `INSERT INTO food_entries (id, day, eaten_at, meal, name, quantity, calories, protein, carbs, fat,
       fiber, sugar, saturated_fat, sodium, extras, source, accuracy, recipe_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      localIsoDate(new Date(eatenAt)),
      eatenAt,
      input.meal ?? mealForTime(new Date(eatenAt)),
      c.name,
      c.quantity,
      c.calories,
      c.protein,
      c.carbs,
      c.fat,
      c.fiber,
      c.sugar,
      c.saturatedFat,
      c.sodium,
      c.extras ? JSON.stringify(c.extras) : null,
      source,
      asFoodAccuracy(input.accuracy),
      input.recipeId ?? null,
      now,
      now,
    ],
  );
  return id;
}

export async function updateEntry(db: Db, id: string, input: FoodInput): Promise<void> {
  const c = clean(input);
  if (!c.name) throw new Error('food name required');
  const current = await getEntry(db, id);
  if (!current) return;
  const eatenAt = input.eatenAt ?? current.eatenAt;
  await db.runAsync(
    `UPDATE food_entries SET day = ?, eaten_at = ?, meal = ?, name = ?, quantity = ?, calories = ?,
       protein = ?, carbs = ?, fat = ?, fiber = ?, sugar = ?, saturated_fat = ?, sodium = ?,
       extras = ?, accuracy = ?, updated_at = ? WHERE id = ?`,
    [
      localIsoDate(new Date(eatenAt)),
      eatenAt,
      input.meal ?? current.meal,
      c.name,
      c.quantity,
      c.calories,
      c.protein,
      c.carbs,
      c.fat,
      c.fiber,
      c.sugar,
      c.saturatedFat,
      c.sodium,
      // Voce modificata senza valori in più (es. dal coach): si tengono quelli già salvati.
      input.extras === undefined
        ? current.extras
          ? JSON.stringify(current.extras)
          : null
        : c.extras
          ? JSON.stringify(c.extras)
          : null,
      input.accuracy === undefined ? current.accuracy : asFoodAccuracy(input.accuracy),
      Date.now(),
      id,
    ],
  );
}

export async function setHealthSamples(
  db: Db,
  id: string,
  ids: Record<string, string> | null,
): Promise<void> {
  await db.runAsync('UPDATE food_entries SET health_samples = ? WHERE id = ?', [
    ids && Object.keys(ids).length ? JSON.stringify(ids) : null,
    id,
  ]);
}

export async function deleteEntry(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM food_entries WHERE id = ?', [id]);
}

export async function getEntry(db: Db, id: string): Promise<FoodEntry | null> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM food_entries WHERE id = ?', [id]);
  return r ? toEntry(r) : null;
}

export async function listDay(db: Db, day: string): Promise<FoodEntry[]> {
  const rows = await db.getAllAsync<Row>(
    'SELECT * FROM food_entries WHERE day = ? ORDER BY eaten_at, created_at',
    [day],
  );
  return rows.map(toEntry);
}

/** Voci mangiate in un intervallo di tempo (epoch ms), in ordine di orario. */
export async function listBetween(db: Db, fromMs: number, toMs: number): Promise<FoodEntry[]> {
  const rows = await db.getAllAsync<Row>(
    'SELECT * FROM food_entries WHERE eaten_at >= ? AND eaten_at <= ? ORDER BY eaten_at, created_at',
    [fromMs, toMs],
  );
  return rows.map(toEntry);
}

type NutrientKey =
  'calories' | 'protein' | 'carbs' | 'fat' | 'fiber' | 'sugar' | 'saturatedFat' | 'sodium';

export function totals(entries: Partial<Pick<FoodEntry, NutrientKey | 'extras'>>[]): FoodTotals {
  const sum = (k: NutrientKey) =>
    Math.round(entries.reduce((a, e) => a + (e[k] ?? 0), 0) * 10) / 10;
  return {
    calories: Math.round(sum('calories')),
    protein: sum('protein'),
    carbs: sum('carbs'),
    fat: sum('fat'),
    fiber: sum('fiber'),
    sugar: sum('sugar'),
    saturatedFat: sum('saturatedFat'),
    sodium: Math.round(sum('sodium')),
    extras: sumExtras(entries.map((e) => e.extras)),
    count: entries.length,
  };
}

export type DailyFoodTotals = { day: string } & FoodTotals;

/** Totali per giorno tra due date (incluse), solo i giorni con almeno una voce. */
export async function dailyTotals(
  db: Db,
  fromDay: string,
  toDay: string,
): Promise<DailyFoodTotals[]> {
  const rows = await db.getAllAsync<{
    day: string;
    calories: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    fiber: number | null;
    sugar: number | null;
    saturated_fat: number | null;
    sodium: number | null;
    n: number;
  }>(
    `SELECT day, SUM(calories) AS calories, SUM(protein) AS protein, SUM(carbs) AS carbs,
       SUM(fat) AS fat, SUM(fiber) AS fiber, SUM(sugar) AS sugar,
       SUM(saturated_fat) AS saturated_fat, SUM(sodium) AS sodium, COUNT(*) AS n
     FROM food_entries WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day`,
    [fromDay, toDay],
  );
  const r1 = (v: number | null) => Math.round((v ?? 0) * 10) / 10;
  // Valori in più: JSON per voce, sommati qui (poche righe per giorno).
  const extraRows = await db.getAllAsync<{ day: string; extras: string }>(
    'SELECT day, extras FROM food_entries WHERE day BETWEEN ? AND ? AND extras IS NOT NULL',
    [fromDay, toDay],
  );
  const extrasByDay = new Map<string, Record<string, number>[]>();
  for (const e of extraRows) {
    const v = cleanExtras(parseJson(e.extras));
    if (v) extrasByDay.set(e.day, [...(extrasByDay.get(e.day) ?? []), v]);
  }
  return rows.map((r) => ({
    day: r.day,
    calories: Math.round(r.calories ?? 0),
    protein: r1(r.protein),
    carbs: r1(r.carbs),
    fat: r1(r.fat),
    fiber: r1(r.fiber),
    sugar: r1(r.sugar),
    saturatedFat: r1(r.saturated_fat),
    sodium: Math.round(r.sodium ?? 0),
    extras: sumExtras(extrasByDay.get(r.day) ?? []),
    count: r.n,
  }));
}

/** Alimenti usati di recente (nomi distinti, l'ultima versione di ciascuno), per riaggiungerli. */
export async function recentFoods(db: Db, limit = 12): Promise<FoodEntry[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT f.* FROM food_entries f
     JOIN (SELECT lower(name) AS k, MAX(eaten_at) AS last FROM food_entries GROUP BY lower(name)) x
       ON lower(f.name) = x.k AND f.eaten_at = x.last
     ORDER BY f.eaten_at DESC LIMIT ?`,
    [limit],
  );
  return rows.map(toEntry);
}

// --- Stato delle giornate del diario --------------------------------------------------------

/** Pasti principali: quelli che, se mancano, rendono incompleta una giornata. */
export const MAIN_MEALS = ['breakfast', 'lunch', 'dinner'] as const satisfies readonly FoodMeal[];

export interface FoodDayMeta {
  day: string;
  /** L'utente ha segnato di aver registrato tutto. */
  complete: boolean;
  /** Pasti saltati davvero (non mangiati). */
  skipped: FoodMeal[];
}

const parseSkipped = (raw: string | null): FoodMeal[] => {
  const v = parseJson(raw);
  return Array.isArray(v)
    ? ([...new Set(v.filter((m) => FOOD_MEALS.includes(m as FoodMeal)))] as FoodMeal[])
    : [];
};

export async function getDayMeta(db: Db, day: string): Promise<FoodDayMeta> {
  const r = await db.getFirstAsync<{ day: string; complete: number; skipped: string | null }>(
    'SELECT day, complete, skipped FROM food_days WHERE day = ?',
    [day],
  );
  return { day, complete: !!r?.complete, skipped: parseSkipped(r?.skipped ?? null) };
}

/** Stato delle giornate tra due date (incluse), solo quelle con qualcosa di segnato. */
export async function listDayMeta(db: Db, fromDay: string, toDay: string): Promise<FoodDayMeta[]> {
  const rows = await db.getAllAsync<{ day: string; complete: number; skipped: string | null }>(
    'SELECT day, complete, skipped FROM food_days WHERE day BETWEEN ? AND ? ORDER BY day',
    [fromDay, toDay],
  );
  return rows.map((r) => ({
    day: r.day,
    complete: !!r.complete,
    skipped: parseSkipped(r.skipped),
  }));
}

async function saveDayMeta(db: Db, meta: FoodDayMeta): Promise<void> {
  await db.runAsync(
    `INSERT INTO food_days (day, complete, skipped, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET complete = excluded.complete, skipped = excluded.skipped,
       updated_at = excluded.updated_at`,
    [
      meta.day,
      meta.complete ? 1 : 0,
      meta.skipped.length ? JSON.stringify(meta.skipped) : null,
      Date.now(),
    ],
  );
}

export async function setDayComplete(db: Db, day: string, complete: boolean): Promise<void> {
  const meta = await getDayMeta(db, day);
  await saveDayMeta(db, { ...meta, complete });
}

export async function setMealSkipped(
  db: Db,
  day: string,
  meal: FoodMeal,
  skipped: boolean,
): Promise<void> {
  const meta = await getDayMeta(db, day);
  const set = new Set(meta.skipped);
  if (skipped) set.add(meal);
  else set.delete(meal);
  await saveDayMeta(db, { ...meta, skipped: FOOD_MEALS.filter((m) => set.has(m)) });
}

/** Per giorno: pasti con voci e quante voci pesate/stimate (per lo stato del diario). */
export async function mealsByDay(
  db: Db,
  fromDay: string,
  toDay: string,
): Promise<Map<string, { meal: FoodMeal; accuracy: FoodAccuracy }[]>> {
  const rows = await db.getAllAsync<{ day: string; meal: string; accuracy: string | null }>(
    'SELECT day, meal, accuracy FROM food_entries WHERE day BETWEEN ? AND ?',
    [fromDay, toDay],
  );
  const out = new Map<string, { meal: FoodMeal; accuracy: FoodAccuracy }[]>();
  for (const r of rows) {
    const list = out.get(r.day) ?? [];
    list.push({ meal: asFoodMeal(r.meal), accuracy: asFoodAccuracy(r.accuracy) });
    out.set(r.day, list);
  }
  return out;
}
