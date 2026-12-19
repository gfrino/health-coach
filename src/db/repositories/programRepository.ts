import {
  inferAutoRule,
  inferDays,
  inferPerWeek,
  isScheduled,
  parseAutoRule,
  parsePerWeek,
  type AutoRule,
  type Weekday,
} from '@/programs/schedule';

import { newId } from '../ids';
import type { Db } from '../types';

/**
 * Programmi: piani con azioni da spuntare (ogni giorno o una volta sola), creati dal coach
 * o dall'utente e sempre modificabili. Le spunte sono per giorno (YYYY-MM-DD locale).
 */

export const PROGRAM_CATEGORIES = [
  'sleep',
  'activity',
  'nutrition',
  'stress',
  'weight',
  'general',
] as const;
export type ProgramCategory = (typeof PROGRAM_CATEGORIES)[number];
export type ProgramStatus = 'active' | 'completed' | 'archived';
export type ItemFrequency = 'daily' | 'once';

export interface ProgramItem {
  id: string;
  programId: string;
  title: string;
  details: string | null;
  frequency: ItemFrequency;
  position: number;
  /** Giorni previsti (1 = lunedì … 7 = domenica); `null` = tutti i giorni. */
  days: Weekday[] | null;
  /** Spunta automatica dai dati di salute (salvata o dedotta dal titolo); `null` = manuale. */
  auto: AutoRule | null;
  /** `true` se la spunta automatica è stata spenta dall'utente. */
  autoOff: boolean;
  /** Sessioni a settimana in giorni liberi (es. 3); `null` = azione quotidiana normale. */
  perWeek: number | null;
}

/** Chi ha spuntato un'azione in un giorno. */
export type CheckSource = 'user' | 'auto';

export interface Program {
  id: string;
  title: string;
  goal: string | null;
  category: ProgramCategory;
  status: ProgramStatus;
  startDay: string;
  durationDays: number | null;
  source: 'user' | 'coach';
  createdAt: number;
  updatedAt: number;
  items: ProgramItem[];
}

export interface ProgramItemInput {
  title: string;
  details?: string | null;
  frequency?: ItemFrequency;
  /** `undefined` = dedotti dal titolo, `null` = tutti i giorni. */
  days?: Weekday[] | null;
  /** `undefined` = dedotta dal titolo, `'off'` = mai in automatico. */
  auto?: AutoRule | 'off' | null;
  /** `undefined` = dedotte dal titolo, `null` = azione quotidiana normale. */
  perWeek?: number | null;
}

export interface ProgramInput {
  title: string;
  goal?: string | null;
  category?: ProgramCategory;
  startDay: string;
  durationDays?: number | null;
  items: ProgramItemInput[];
}

interface ProgramRow {
  id: string;
  title: string;
  goal: string | null;
  category: string;
  status: string;
  start_day: string;
  duration_days: number | null;
  source: string;
  created_at: number;
  updated_at: number;
}

interface ItemRow {
  id: string;
  program_id: string;
  title: string;
  details: string | null;
  frequency: string;
  position: number;
  days: string | null;
  auto_rule: string | null;
  per_week: number | null;
}

const parseJson = (v: string | null): unknown => {
  if (!v) return null;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return null;
  }
};

export const asCategory = (v: unknown): ProgramCategory =>
  PROGRAM_CATEGORIES.includes(v as ProgramCategory) ? (v as ProgramCategory) : 'general';

const toItem = (r: ItemRow): ProgramItem => {
  const frequency = r.frequency === 'once' ? 'once' : 'daily';
  const storedDays = parseJson(r.days);
  const days = Array.isArray(storedDays)
    ? (storedDays.filter((d) => typeof d === 'number' && d >= 1 && d <= 7) as Weekday[])
    : null;
  const stored = parseAutoRule(parseJson(r.auto_rule));
  return {
    id: r.id,
    programId: r.program_id,
    title: r.title,
    details: r.details,
    frequency,
    position: r.position,
    // Colonna vuota (programmi creati prima): giorni e regola dedotti dal titolo.
    days:
      frequency === 'once'
        ? null
        : r.days === null
          ? inferDays(r.title)
          : days?.length
            ? days
            : null,
    auto:
      frequency === 'once' || stored === 'off'
        ? null
        : (stored ?? (r.auto_rule === null ? inferAutoRule(r.title, r.details) : null)),
    autoOff: stored === 'off',
    perWeek:
      frequency === 'once'
        ? null
        : r.per_week === null
          ? inferPerWeek(`${r.title} ${r.details ?? ''}`)
          : parsePerWeek(r.per_week),
  };
};

/**
 * Un programma con una sola azione quotidiana (es. "Tennis 3 volte a settimana" → "Sessione di
 * gioco"): quello che il titolo dell'azione non dice si ricava dal titolo del programma.
 */
function withProgramHints(title: string, rows: ItemRow[], items: ProgramItem[]): ProgramItem[] {
  const daily = items.filter((i) => i.frequency === 'daily');
  if (daily.length !== 1) return items;
  const only = daily[0]!;
  const row = rows.find((r) => r.id === only.id);
  if (!row) return items;
  const patch: Partial<ProgramItem> = {};
  if (row.per_week === null && only.perWeek === null && !only.days) {
    const n = inferPerWeek(title);
    if (n) patch.perWeek = n;
  }
  if (row.auto_rule === null && !only.auto) {
    const rule = inferAutoRule(title);
    if (rule) patch.auto = rule;
  }
  return Object.keys(patch).length
    ? items.map((i) => (i.id === only.id ? { ...i, ...patch } : i))
    : items;
}

/** Valori per le colonne days / auto_rule: `undefined` = colonna vuota (si deduce dal titolo). */
const daysValue = (d: Weekday[] | null | undefined) =>
  d === undefined ? null : JSON.stringify(d ?? []);
const autoValue = (a: AutoRule | 'off' | null | undefined) =>
  a === undefined || a === null ? null : JSON.stringify(a);
const perWeekValue = (n: number | null | undefined) =>
  n === undefined ? null : (parsePerWeek(n) ?? 0);

const toProgram = (r: ProgramRow, items: ProgramItem[]): Program => ({
  id: r.id,
  title: r.title,
  goal: r.goal,
  category: asCategory(r.category),
  status: r.status === 'completed' || r.status === 'archived' ? r.status : 'active',
  startDay: r.start_day,
  durationDays: r.duration_days,
  source: r.source === 'coach' ? 'coach' : 'user',
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  items,
});

async function itemsFor(
  db: Db,
  programs: { id: string; title: string }[],
): Promise<Map<string, ProgramItem[]>> {
  const map = new Map<string, ProgramItem[]>();
  if (!programs.length) return map;
  const rows = await db.getAllAsync<ItemRow>(
    `SELECT id, program_id, title, details, frequency, position, days, auto_rule, per_week FROM program_items
     WHERE program_id IN (${programs.map(() => '?').join(',')}) ORDER BY position, created_at`,
    programs.map((p) => p.id),
  );
  for (const r of rows) {
    const list = map.get(r.program_id) ?? [];
    list.push(toItem(r));
    map.set(r.program_id, list);
  }
  for (const p of programs) {
    const list = map.get(p.id);
    if (list)
      map.set(
        p.id,
        withProgramHints(
          p.title,
          rows.filter((r) => r.program_id === p.id),
          list,
        ),
      );
  }
  return map;
}

export async function listPrograms(
  db: Db,
  status?: ProgramStatus | ProgramStatus[],
): Promise<Program[]> {
  const statuses = status === undefined ? null : Array.isArray(status) ? status : [status];
  const rows = await db.getAllAsync<ProgramRow>(
    `SELECT * FROM programs ${
      statuses ? `WHERE status IN (${statuses.map(() => '?').join(',')})` : ''
    } ORDER BY updated_at DESC`,
    statuses ?? [],
  );
  const items = await itemsFor(db, rows);
  return rows.map((r) => toProgram(r, items.get(r.id) ?? []));
}

export async function getProgram(db: Db, id: string): Promise<Program | null> {
  const row = await db.getFirstAsync<ProgramRow>('SELECT * FROM programs WHERE id = ?', [id]);
  if (!row) return null;
  return toProgram(row, (await itemsFor(db, [row])).get(id) ?? []);
}

async function touch(db: Db, programId: string) {
  await db.runAsync('UPDATE programs SET updated_at = ? WHERE id = ?', [Date.now(), programId]);
}

export async function createProgram(
  db: Db,
  input: ProgramInput,
  source: 'user' | 'coach' = 'user',
): Promise<string> {
  const id = newId();
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO programs (id, title, goal, category, status, start_day, duration_days, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      [
        id,
        input.title.trim(),
        input.goal?.trim() || null,
        input.category ?? 'general',
        input.startDay,
        input.durationDays ?? null,
        source,
        now,
        now,
      ],
    );
    let position = 0;
    for (const item of input.items) await insertItem(db, id, item, position++, now);
  });
  return id;
}

async function insertItem(
  db: Db,
  programId: string,
  item: ProgramItemInput,
  position: number,
  now: number,
): Promise<string> {
  const id = newId();
  await db.runAsync(
    `INSERT INTO program_items (id, program_id, title, details, frequency, position, days, auto_rule, per_week, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      programId,
      item.title.trim(),
      item.details?.trim() || null,
      item.frequency === 'once' ? 'once' : 'daily',
      position,
      daysValue(item.days),
      autoValue(item.auto),
      perWeekValue(item.perWeek),
      now,
    ],
  );
  return id;
}

export async function updateProgram(
  db: Db,
  id: string,
  patch: Partial<{
    title: string;
    goal: string | null;
    category: ProgramCategory;
    status: ProgramStatus;
    durationDays: number | null;
  }>,
): Promise<boolean> {
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  const col = (c: string, v: string | number | null) => {
    sets.push(`${c} = ?`);
    args.push(v);
  };
  if (patch.title !== undefined && patch.title.trim()) col('title', patch.title.trim());
  if (patch.goal !== undefined) col('goal', patch.goal?.trim() || null);
  if (patch.category !== undefined) col('category', patch.category);
  if (patch.status !== undefined) col('status', patch.status);
  if (patch.durationDays !== undefined) col('duration_days', patch.durationDays);
  col('updated_at', Date.now());
  const res = await db.runAsync(`UPDATE programs SET ${sets.join(', ')} WHERE id = ?`, [
    ...args,
    id,
  ]);
  return res.changes > 0;
}

export async function deleteProgram(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM programs WHERE id = ?', [id]);
}

export async function addItem(db: Db, programId: string, item: ProgramItemInput): Promise<string> {
  const max = await db.getFirstAsync<{ p: number | null }>(
    'SELECT MAX(position) AS p FROM program_items WHERE program_id = ?',
    [programId],
  );
  const id = await insertItem(db, programId, item, (max?.p ?? -1) + 1, Date.now());
  await touch(db, programId);
  return id;
}

export async function updateItem(
  db: Db,
  itemId: string,
  patch: Partial<{
    title: string;
    details: string | null;
    frequency: ItemFrequency;
    days: Weekday[] | null;
    auto: AutoRule | 'off' | null;
    perWeek: number | null;
  }>,
): Promise<boolean> {
  const item = await db.getFirstAsync<{ program_id: string }>(
    'SELECT program_id FROM program_items WHERE id = ?',
    [itemId],
  );
  if (!item) return false;
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if (patch.title !== undefined && patch.title.trim()) {
    sets.push('title = ?');
    args.push(patch.title.trim());
  }
  if (patch.details !== undefined) {
    sets.push('details = ?');
    args.push(patch.details?.trim() || null);
  }
  if (patch.frequency !== undefined) {
    sets.push('frequency = ?');
    args.push(patch.frequency === 'once' ? 'once' : 'daily');
  }
  if (patch.days !== undefined) {
    sets.push('days = ?');
    args.push(daysValue(patch.days));
  }
  if (patch.auto !== undefined) {
    sets.push('auto_rule = ?');
    args.push(autoValue(patch.auto));
  }
  if (patch.perWeek !== undefined) {
    sets.push('per_week = ?');
    args.push(perWeekValue(patch.perWeek));
  }
  if (sets.length)
    await db.runAsync(`UPDATE program_items SET ${sets.join(', ')} WHERE id = ?`, [
      ...args,
      itemId,
    ]);
  await touch(db, item.program_id);
  return true;
}

export async function removeItem(db: Db, itemId: string): Promise<void> {
  const item = await db.getFirstAsync<{ program_id: string }>(
    'SELECT program_id FROM program_items WHERE id = ?',
    [itemId],
  );
  await db.runAsync('DELETE FROM program_items WHERE id = ?', [itemId]);
  if (item) await touch(db, item.program_id);
}

/**
 * Spunte: per le azioni quotidiane conta il giorno indicato; per quelle "una volta" basta
 * una spunta qualsiasi (restano fatte). Togliere una spunta messa in automatico la segna come
 * "skip", così non viene rimessa dal prossimo allenamento sincronizzato.
 */
export async function setItemDone(db: Db, item: ProgramItem, day: string, done: boolean) {
  if (done) {
    await db.runAsync(
      "INSERT OR REPLACE INTO program_checks (item_id, day, done_at, source) VALUES (?, ?, ?, 'user')",
      [item.id, day, Date.now()],
    );
  } else if (item.frequency === 'once') {
    await db.runAsync('DELETE FROM program_checks WHERE item_id = ?', [item.id]);
  } else if (item.auto) {
    await db.runAsync(
      "INSERT OR REPLACE INTO program_checks (item_id, day, done_at, source) VALUES (?, ?, ?, 'skip')",
      [item.id, day, Date.now()],
    );
  } else {
    await db.runAsync('DELETE FROM program_checks WHERE item_id = ? AND day = ?', [item.id, day]);
  }
}

/** Spunta automatica (non sovrascrive mai una spunta o un "skip" dell'utente). */
export async function setItemAutoDone(db: Db, itemId: string, day: string): Promise<boolean> {
  const r = await db.runAsync(
    "INSERT OR IGNORE INTO program_checks (item_id, day, done_at, source) VALUES (?, ?, ?, 'auto')",
    [itemId, day, Date.now()],
  );
  return r.changes > 0;
}

/** Spunte del giorno indicato con chi le ha messe (le "una volta" contano in qualsiasi giorno). */
export async function dayChecks(
  db: Db,
  items: ProgramItem[],
  day: string,
): Promise<Map<string, CheckSource>> {
  const out = new Map<string, CheckSource>();
  if (!items.length) return out;
  const rows = await db.getAllAsync<{ item_id: string; day: string; source: string }>(
    `SELECT item_id, day, source FROM program_checks
     WHERE source <> 'skip' AND item_id IN (${items.map(() => '?').join(',')})`,
    items.map((i) => i.id),
  );
  const freq = new Map(items.map((i) => [i.id, i.frequency]));
  for (const r of rows) {
    if (freq.get(r.item_id) === 'once' || r.day === day)
      out.set(r.item_id, r.source === 'auto' ? 'auto' : 'user');
  }
  return out;
}

/** Azioni fatte nel giorno indicato (le "una volta" contano se fatte in qualsiasi giorno). */
export async function doneItemIds(db: Db, items: ProgramItem[], day: string): Promise<Set<string>> {
  return new Set((await dayChecks(db, items, day)).keys());
}

/** Spunte per giorno nel periodo (per la costanza degli ultimi giorni). */
export async function checksBetween(
  db: Db,
  items: ProgramItem[],
  fromDay: string,
  toDay: string,
): Promise<{ itemId: string; day: string; source: CheckSource }[]> {
  if (!items.length) return [];
  const rows = await db.getAllAsync<{ item_id: string; day: string; source: string }>(
    `SELECT item_id, day, source FROM program_checks
     WHERE source <> 'skip' AND day >= ? AND day <= ? AND item_id IN (${items.map(() => '?').join(',')})`,
    [fromDay, toDay, ...items.map((i) => i.id)],
  );
  return rows.map((r) => ({
    itemId: r.item_id,
    day: r.day,
    source: r.source === 'auto' ? 'auto' : 'user',
  }));
}

/** L'azione è prevista nel giorno indicato? (Le "una volta" sono sempre previste finché non fatte.) */
export function itemScheduled(item: ProgramItem, day: string): boolean {
  return item.frequency === 'once' || isScheduled(item.days, day);
}

/** Giorno del programma (1 = primo giorno). */
export function programDay(p: Pick<Program, 'startDay'>, today: string): number {
  const a = new Date(`${p.startDay}T12:00:00`).getTime();
  const b = new Date(`${today}T12:00:00`).getTime();
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

// ── Check-in quotidiani del coach ────────────────────────────────────────────

export async function getCheckin(
  db: Db,
  id: string,
): Promise<{ conversationId: string | null; summary: string | null } | null> {
  const row = await db.getFirstAsync<{ conversation_id: string | null; summary: string | null }>(
    'SELECT conversation_id, summary FROM daily_checkins WHERE id = ?',
    [id],
  );
  return row ? { conversationId: row.conversation_id, summary: row.summary } : null;
}

export async function saveCheckin(
  db: Db,
  id: string,
  conversationId: string | null,
  summary: string | null,
): Promise<void> {
  await db.runAsync(
    'INSERT OR REPLACE INTO daily_checkins (id, conversation_id, summary, created_at) VALUES (?, ?, ?, ?)',
    [id, conversationId, summary, Date.now()],
  );
}

/** Testi brevi dei check-in recenti (riassunto o notifica scritta dall'AI), dal più recente. */
export async function recentCheckinSummaries(
  db: Db,
  sinceMs: number,
): Promise<{ id: string; summary: string; createdAt: number }[]> {
  const rows = await db.getAllAsync<{ id: string; summary: string | null; created_at: number }>(
    'SELECT id, summary, created_at FROM daily_checkins WHERE created_at >= ? AND summary IS NOT NULL ORDER BY created_at DESC',
    [sinceMs],
  );
  return rows.map((r) => ({ id: r.id, summary: r.summary!, createdAt: r.created_at }));
}

/** Testo degli ultimi check-in del coach (per non ripetere gli stessi consigli). */
export async function recentCheckinTexts(
  db: Db,
  limit = 3,
): Promise<{ id: string; text: string }[]> {
  const rows = await db.getAllAsync<{ id: string; text: string | null }>(
    `SELECT d.id, (SELECT m.content FROM messages m WHERE m.conversation_id = d.conversation_id
        AND m.role = 'assistant' AND m.status = 'complete' ORDER BY m.created_at LIMIT 1) AS text
     FROM daily_checkins d WHERE d.conversation_id IS NOT NULL ORDER BY d.created_at DESC LIMIT ?`,
    [limit],
  );
  return rows.filter((r) => r.text).map((r) => ({ id: r.id, text: r.text! }));
}
