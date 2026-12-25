import type { ChatMessage } from '@/ai/types';
import type { CoachConfig, SupportedLanguage } from '@/config/settingsSchema';
import { nutrientLines, type NutrientReport } from '@/food/nutrientReport';
import { goalsForPrompt } from '@/goals/goals';
import { localIsoDate } from '@/lib/dates';
import { extraMeasuresSection, type CycleInfo, type ExtraMeasure } from './extraMeasuresText';

import { dietGuideText } from './diets';
import type { Insights } from './insights';
import {
  ANSWER_GUIDE,
  coachIdentity,
  EVIDENCE_RULE,
  GETTING_TO_KNOW,
  MEMORY_RULE,
  JOURNAL_RULE,
  MEDICAL_PROMPTS,
  FORMAT_RULE,
  SAFETY_RULES,
  TONE_PROMPTS,
  LANGUAGE_NAMES,
} from './prompts';

/**
 * Composizione del contesto inviato al provider a ogni richiesta (le API sono stateless:
 * la memoria la gestisce l'app). Principio di minimizzazione: solo dati aggregati e solo
 * le sezioni che contengono qualcosa.
 */

export interface ProfileContext {
  sex?: 'female' | 'male' | 'other' | null;
  birthDate?: string | null;
  heightCm?: number | null;
  weightKg?: number | null;
  goals?: string[];
  conditions?: { name: string; notes?: string | null }[];
  medications?: {
    name: string;
    kind: 'medication' | 'supplement';
    dosage?: string | null;
    frequency?: string | null;
  }[];
  allergies?: { substance: string; reaction?: string | null }[];
  /** Righe già calcolate dall'app sul progresso verso il peso obiettivo. */
  weightGoal?: string[] | null;
}

export interface MetricSummary {
  label: string;
  unit: string;
  /** Media dei 7/30 giorni completi prima di oggi, solo sui giorni con dati (dailyStats). */
  avg7?: number | null;
  avg30?: number | null;
  /** Giorni con dati nelle due finestre. */
  days7?: number;
  days30?: number;
  /** Ultimo giorno completo con dati (per i totali giornalieri: mai oggi, che è parziale). */
  last?: number | null;
  lastDay?: string | null;
  /** Totale di oggi ancora in corso (passi, calorie…), con l'ora dell'ultimo dato. */
  today?: number | null;
  todayAsOf?: number | null;
  /** Da dove viene il numero (es. "Apple Watch", "Apple Health"). */
  source?: string | null;
  trend?: 'up' | 'down' | 'stable' | null;
}

export interface LabHighlight {
  name: string;
  value: number | string;
  unit?: string | null;
  refLow?: number | null;
  refHigh?: number | null;
  date: string;
}

export interface JournalContext {
  date: string;
  mood?: number | null;
  energy?: number | null;
  text?: string | null;
  tags?: string[];
  symptoms?: string[];
}

export interface ProgramContext {
  id: string;
  title: string;
  goal: string | null;
  day: number;
  durationDays: number | null;
  /** Percentuale di azioni quotidiane fatte negli ultimi 7 giorni (null se appena iniziato). */
  adherence7: number | null;
  items: {
    id: string;
    title: string;
    frequency: 'daily' | 'once';
    done: boolean;
    /** Chi l'ha spuntata oggi: l'utente o l'app da un allenamento. */
    doneBy?: 'user' | 'auto' | null;
    /** Prevista oggi (le azioni con giorni fissi non lo sono tutti i giorni). */
    scheduledToday?: boolean;
    /** Giorni previsti ("mon, wed"), null = ogni giorno. */
    days?: string | null;
    /** Spunta automatica dai dati di salute, descritta. */
    auto?: string | null;
    /** Ultimi 7 giorni completi: giorni fatti su giorni previsti. */
    recent?: { done: number; scheduled: number } | null;
    /** Ultimo giorno in cui è stata fatta. */
    lastDone?: string | null;
    /** Sessioni a settimana in giorni liberi (null = quotidiana / giorni fissi). */
    perWeek?: number | null;
    /** Sessioni fatte nella settimana corrente (lunedì–oggi), per le azioni per_week. */
    week?: { done: number } | null;
  }[];
}

export interface CoachContextInput {
  coach: CoachConfig;
  language: SupportedLanguage;
  profile?: ProfileContext;
  /** Fatti ricordati sull'utente (id per aggiornarli con il tool remember). */
  memoryFacts?: { id: string; text: string }[];
  summaries?: { date: string; text: string }[];
  metrics?: MetricSummary[];
  anomalies?: string[];
  /** Osservazioni già calcolate dall'app (confronti, giudizi, focus). */
  insights?: Insights;
  labs?: LabHighlight[];
  journal?: JournalContext[];
  /** Documenti della Cartella salute (solo elenco; il contenuto si apre con read_document). */
  records?: {
    id: string;
    title: string;
    date: string | null;
    kind: string;
    /** Riassunto scritto dall'AI quando ha letto il documento. */
    summary?: string | null;
  }[];
  /** Programmi attivi con le azioni e le spunte di oggi. */
  programs?: ProgramContext[];
  /** Ricette salvate (titolo, pasto, preferita, quante volte cucinata). */
  recipes?: { id: string; title: string; meal: string; favorite: boolean; cooked: number }[];
  /** Diario alimentare: voci di oggi, media dei giorni registrati, obiettivo calcolato dall'app. */
  food?: FoodContext | null;
  /** Altre misure di salute presenti (VO2 max, grasso corporeo, acqua…) e ciclo mestruale. */
  extras?: ExtraMeasure[];
  cycle?: CycleInfo | null;
  /** Prompt ridotto per i modelli sul telefono (contesto ~4K token). */
  compact?: boolean;
  /** Quando sono stati letti i totali di oggi dalla sorgente (null = non noto). */
  todayTotalsAt?: number | null;
  /** Data corrente (YYYY-MM-DD) e ora locale: in fondo al prompt per non invalidare la cache. */
  now: Date;
}

export function ageFromBirthDate(birthDate: string, now: Date): number | null {
  const d = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
/** Ora locale HH:MM di un istante (per "dati fino alle 16:40"). */
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function profileSection(p: ProfileContext | undefined, now: Date): string | null {
  if (!p) return null;
  const lines: string[] = [];
  const basics: string[] = [];
  if (p.sex) basics.push(`sex: ${p.sex}`);
  const age = p.birthDate ? ageFromBirthDate(p.birthDate, now) : null;
  if (age !== null) basics.push(`age: ${age}`);
  if (p.heightCm) basics.push(`height: ${fmt(p.heightCm)} cm`);
  if (p.weightKg) basics.push(`weight: ${fmt(p.weightKg)} kg`);
  if (p.heightCm && p.weightKg) basics.push(`BMI: ${fmt(p.weightKg / (p.heightCm / 100) ** 2)}`);
  if (basics.length) lines.push(`- ${basics.join(', ')}`);
  if (p.goals?.length) lines.push(`- Goals: ${goalsForPrompt(p.goals).join('; ')}`);
  if (p.conditions?.length) {
    lines.push(
      `- Conditions: ${p.conditions.map((c) => (c.notes ? `${c.name} (${c.notes})` : c.name)).join('; ')}`,
    );
  }
  const meds = p.medications?.filter((m) => m.kind === 'medication') ?? [];
  const supps = p.medications?.filter((m) => m.kind === 'supplement') ?? [];
  const medText = (m: NonNullable<ProfileContext['medications']>[number]) =>
    [m.name, m.dosage, m.frequency].filter(Boolean).join(' ');
  if (meds.length) lines.push(`- Prescribed medications: ${meds.map(medText).join('; ')}`);
  if (supps.length) lines.push(`- Supplements: ${supps.map(medText).join('; ')}`);
  if (p.allergies?.length) {
    lines.push(
      `- Allergies: ${p.allergies.map((a) => (a.reaction ? `${a.substance} (${a.reaction})` : a.substance)).join('; ')}`,
    );
  }
  return lines.length ? `USER PROFILE\n${lines.join('\n')}` : null;
}

/** Obiettivi in primo piano: l'app è orientata al risultato che l'utente vuole raggiungere. */
function goalSection(p: ProfileContext | undefined): string | null {
  if (!p?.goals?.length && !p?.weightGoal?.length) return null;
  const lines: string[] = [];
  if (p.goals?.length) lines.push(`- They want to: ${goalsForPrompt(p.goals).join('; ')}.`);
  for (const l of p.weightGoal ?? []) lines.push(`- ${l}`);
  return `THEIR GOALS (the reason they use the app: steer every answer toward them)\n${lines.join('\n')}`;
}

function metricsSection(
  metrics: MetricSummary[] | undefined,
  anomalies: string[] | undefined,
): string | null {
  const lines: string[] = [];
  for (const m of metrics ?? []) {
    const parts: string[] = [];
    const avgPart = (n: number, v: number | null | undefined, days: number | undefined) =>
      v != null
        ? `${n}-day avg ${fmt(v)}${days != null && days < n ? ` (only ${days} of ${n} days have data)` : ''}`
        : `${n}-day avg: no data`;
    parts.push(avgPart(7, m.avg7, m.days7));
    parts.push(avgPart(30, m.avg30, m.days30));
    if (m.last != null)
      parts.push(`latest complete ${fmt(m.last)}${m.lastDay ? ` (${m.lastDay})` : ''}`);
    if (m.today != null)
      parts.push(
        `today so far ${fmt(m.today)} (PARTIAL: the day is not over${m.todayAsOf ? `, data up to ${clock(m.todayAsOf)}` : ''})`,
      );
    if (m.trend) parts.push(`trend ${m.trend}`);
    if (m.source) parts.push(`source ${m.source}`);
    lines.push(`- ${m.label} (${m.unit}): ${parts.join(', ')}`);
  }
  for (const a of anomalies ?? []) lines.push(`- Notable: ${a}`);
  return lines.length
    ? `HEALTH DATA SNAPSHOT (averages are over complete days before today, counting only days with data; "no data" means nothing was recorded, never zero)\n${lines.join('\n')}`
    : null;
}

function insightsSection(
  insights: Insights | undefined,
  anomalies: string[] | undefined,
): string | null {
  if (!insights?.lines.length && !anomalies?.length) return null;
  const lines = [
    ...(insights?.lines ?? []).map((l) => `- ${l}`),
    ...(anomalies ?? []).map((a) => `- Notable: ${a}`),
  ];
  if (insights?.focus) lines.push(`- Suggested focus: ${insights.focus}`);
  const recent = insights?.recent.length
    ? `\n${insights.recent.map((r) => `- ${r}`).join('\n')}`
    : '';
  return `KEY FACTS (computed by the app from the user's data; trust these numbers)\n${lines.join('\n')}${recent}`;
}

function labsSection(labs: LabHighlight[] | undefined): string | null {
  if (!labs?.length) return null;
  const lines = labs.map((l) => {
    const range =
      l.refLow != null || l.refHigh != null
        ? ` (reference ${l.refLow ?? '…'}–${l.refHigh ?? '…'})`
        : '';
    const flag =
      typeof l.value === 'number' && l.refHigh != null && l.value > l.refHigh
        ? ' HIGH'
        : typeof l.value === 'number' && l.refLow != null && l.value < l.refLow
          ? ' LOW'
          : '';
    return `- ${l.date} ${l.name}: ${l.value}${l.unit ? ` ${l.unit}` : ''}${range}${flag}`;
  });
  return `LAB RESULTS (latest value of each test, read from the user's reports; use get_lab_results for the history of a test)\n${lines.join('\n')}\nBase your advice on these real values when relevant, and mention the date of the result.`;
}

function recordsSection(
  records: CoachContextInput['records'],
  compact: boolean | undefined,
): string | null {
  if (!records?.length) return null;
  const list = (compact ? records.slice(0, 5) : records.slice(0, 25)).map((r) => {
    const summary = r.summary ? `\n  Summary: ${r.summary.slice(0, compact ? 240 : 500)}` : '';
    return `- ${compact ? '' : `[${r.id}] `}${r.title}${r.date ? ` — ${r.date}` : ''} (${r.kind})${summary}`;
  });
  const how = compact
    ? 'The summaries and LAB RESULTS above come from these documents: use them. You cannot open the full documents with the on-device model.'
    : 'Each summary and the LAB RESULTS were read from these documents. When the user asks about a report, exam, test result or document (e.g. "my latest Withings report") and you need more detail, call read_document with its id and base your answer on its contents. Never say you cannot see a document listed here. the user asks about a report, exam, test result or document (e.g. "my latest Withings report"), call read_document with its id and base your answer on its contents. Never say you cannot see a document listed here.';
  return `HEALTH RECORDS (documents the user saved in the app, newest first)\n${list.join('\n')}\n${how}`;
}

function journalSection(journal: JournalContext[] | undefined): string | null {
  if (!journal?.length) return null;
  const lines = journal.map((j) => {
    const bits = [
      j.mood != null ? `mood ${j.mood}/5` : null,
      j.energy != null ? `energy ${j.energy}/5` : null,
      j.symptoms?.length ? `symptoms: ${j.symptoms.join(', ')}` : null,
      j.tags?.length ? `tags: ${j.tags.join(', ')}` : null,
    ].filter(Boolean);
    const text = j.text ? ` — "${j.text.slice(0, 280)}"` : '';
    return `- ${j.date}: ${bits.join(', ')}${text}`;
  });
  return `RECENT JOURNAL ENTRIES (what the user wrote about how they feel)\n${lines.join('\n')}`;
}

/**
 * Dichiara esplicitamente quali dati MANCANO: i modelli (soprattutto quelli piccoli sul telefono)
 * altrimenti tendono a inventare valori plausibili. Messo in fondo, vicino alla domanda.
 */
export function dataAvailabilitySection(input: CoachContextInput): string {
  const missing: string[] = [];
  if (
    !input.metrics?.length &&
    !input.anomalies?.length &&
    !input.insights?.lines.length &&
    !input.extras?.length
  )
    missing.push('health measurements (activity, sleep, heart, body)');
  if (!input.labs?.length) missing.push('lab results');
  if (!input.journal?.length) missing.push('journal entries');
  const rule =
    'Only mention values, dates, days or trends that appear explicitly above or in tool results. Never guess or invent them.';
  return missing.length
    ? `DATA AVAILABILITY
Not available: ${missing.join('; ')}. If the user asks about these, say you don't have that data yet and explain how it will appear (connecting Apple Health / Health Connect, adding lab reports, writing in the journal).
${rule}`
    : `DATA AVAILABILITY
${rule}`;
}

const PROGRAM_RULE = `PROGRAMS
When the user asks for a plan, a routine or a program (or agrees to one you proposed), create it with create_program: a short title, the goal, 3–7 concrete, doable actions (recurring habits or one-time steps), each with a one-line how-to. A habit for some weekdays is ONE action with days, never one action per weekday; a habit done N times a week on free days (e.g. tennis 3 times a week) is ONE action with per_week and no days; put the workout and its minutes in the title (e.g. "20 min walk") so it ticks itself when the health app records it. Adapt it to their data, conditions, diet and preferences. To change an existing program (add, edit or remove actions, rename, mark it completed) use update_program with ids from ACTIVE PROGRAMS. Tell the user the program is in the Programs tab, where they can tick actions and edit it. When relevant, encourage progress on their active programs: base it on the last 7 days and the last time each action was done (see ACTIVE PROGRAMS), never say they did nothing just because today is not ticked yet.`;

export interface FoodContext {
  today: {
    id: string;
    meal: string;
    name: string;
    quantity: string | null;
    kcal: number | null;
    /** Pesata o stimata. */
    accuracy?: 'weighed' | 'estimated';
  }[];
  /** Stato del diario di oggi (pasti registrati, saltati, non registrati; pesate/stimate). */
  todayStatus?: string;
  /** Giorni con voci negli ultimi 7 (oggi escluso) lasciati fuori dalle medie perché incompleti. */
  incomplete7?: number;
  todayTotals: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber?: number;
    sugar?: number;
    saturatedFat?: number;
    sodium?: number;
    extras?: Record<string, number>;
  };
  /** Valori in più che l'utente traccia (id, nome per il modello, unità). */
  trackers?: { id: string; name: string; unit: string }[];
  /** Media sulle giornate complete degli ultimi 7 (oggi escluso). */
  avg7: { calories: number; days: number; incomplete?: number } | null;
  target: { kcal: number; custom: boolean; paceKgWeek?: number | null } | null;
  /** Proteine al giorno stimate dall'app (g e g/kg). */
  protein?: { grams: number; perKg: number } | null;
  /** Medie dei nutrienti rispetto ai valori di riferimento (ieri, 7, 30, 365 giorni). */
  nutrients?: NutrientReport | null;
  /** Battito prima e dopo i pasti, ultimi 30 giorni (solo aggregati calcolati dall'app). */
  heart?: {
    meals: number;
    avgHrDelta: number | null;
    avgHrvDelta: number | null;
    /** Legami chiari, es. "carbs→hr +0.62". */
    links: { nutrient: string; target: 'hr' | 'hrv'; r: number }[];
  } | null;
}

/** Riga per il prompt: la risposta del cuore ai pasti, con le cautele del caso. */
export function heartMealLine(heart: FoodContext['heart']): string | null {
  if (!heart || heart.meals < 1) return null;
  const links = heart.links.length
    ? ` Clear links: ${heart.links
        .map(
          (l) =>
            `more ${l.nutrient} → ${l.target === 'hr' ? 'heart rate' : 'HRV'} ${l.r > 0 ? 'higher' : 'lower'} after the meal (r ${l.r})`,
        )
        .join('; ')}.`
    : ' No clear link with carbs, sugar or calories yet.';
  return `HEART AFTER MEALS (last 30 days, ${heart.meals} meals analyzed by the app: heart rate 30–120 min after vs 60–5 min before)${heart.avgHrDelta != null ? `: average change ${heart.avgHrDelta > 0 ? '+' : ''}${heart.avgHrDelta} bpm` : ''}${heart.avgHrvDelta != null ? `, HRV ${heart.avgHrvDelta > 0 ? '+' : ''}${heart.avgHrvDelta} ms` : ''}.${links} A correlation, not a cause (sleep, coffee, stress, movement matter); never a medical judgment. Details and chart: Food tab.`;
}

const FOOD_RULE = `FOOD DIARY
When the user tells you what they ate or drank (now or earlier today), log it with log_food in the same turn: split it into foods, estimate calories and macros for the portion they said (typical portions if not said), and pick the meal from what they say or the time. Never log something already in FOOD TODAY. Then confirm in one short phrase with the estimated total (e.g. "Logged: about 450 kcal"); they can correct it in the Food tab. Calories are estimates: say "about". Never judge or moralize about food; respect their diet and approach. Relate meals to their goals, labs and calorie target only when useful. If FOOD TODAY lists values the user tracks (e.g. fructose, caffeine), also estimate them in log_food extras and mention them when they matter.
NUTRIENT CHECK (when present) compares their diary with adult daily reference values over yesterday, 7, 30 and 365 days. Use it to spot possible shortfalls (low) or excesses (high): a pattern over weeks or months matters far more than one day. When it is relevant, or when they ask about nutrition, energy or tiredness, mention it with the numbers, suggest foods that fit their diet and tastes, and say it is an estimate from the logged days. For a shortfall that lasts a month or more, suggest asking their doctor about a blood test (lab results, if any, weigh more than diary estimates). Never diagnose a deficiency and never prescribe supplements or doses.`;

/** Come leggere il diario: un pasto non registrato è un dato mancante, non zero calorie. */
const DIARY_RULE_COMPACT = `A meal NOT LOGGED is missing data, not zero; estimated entries are approximate; judge intake only on complete days.`;

export const DIARY_RULE = `How to read the diary: a meal that is NOT LOGGED is missing data, never "they ate nothing" or "too few calories". Entries are weighed or estimated (photo, description, rough portion): treat estimated totals as approximate. Judge calories and protein (too low, too high, on target) only on complete days (marked complete, or every main meal logged or skipped); for today or any incomplete day, say which meals are missing before any judgment, or ask. Averages and nutrient trends below use complete days only.`;

export function foodSection(
  food: FoodContext | null | undefined,
  compact?: boolean,
): string | null {
  if (!food) return null;
  const t = food.todayTotals;
  const head = [
    !food.today.length
      ? 'Today: nothing logged yet (no data: it does not mean they ate nothing)'
      : `Today so far: ${t.calories} kcal (protein ${t.protein} g, carbs ${t.carbs} g, fat ${t.fat} g${t.saturatedFat ? ` of which saturated ${t.saturatedFat} g` : ''}${t.fiber ? `, fiber ${t.fiber} g` : ''}${t.sugar ? `, sugar ${t.sugar} g` : ''}${t.sodium ? `, sodium ${t.sodium} mg` : ''}; estimates, the day is not over) in ${food.today.length} foods`,
    food.target
      ? `daily target ${food.target.kcal} kcal (${food.target.custom ? 'set by the user' : `estimated by the app from profile and activity${food.target.paceKgWeek ? `, for about ${food.target.paceKgWeek} kg/week toward their weight goal` : ''}`})`
      : null,
    food.protein
      ? `daily protein target about ${food.protein.grams} g (${food.protein.perKg} g/kg, app estimate from weight, age, activity and goals)`
      : null,
    food.avg7
      ? `average of the ${food.avg7.days} complete days in the last 7: ${food.avg7.calories} kcal${food.avg7.incomplete ? ` (${food.avg7.incomplete} incomplete days left out)` : ''}`
      : food.incomplete7
        ? `no complete day in the last 7 (${food.incomplete7} days only partly logged): do not judge the usual intake from the diary`
        : null,
  ]
    .filter(Boolean)
    .join('; ');
  const tracked = food.trackers?.length
    ? `Values the user tracks today (estimates; keep them in mind for their goals and conditions): ${food.trackers
        .map(
          (tr) =>
            `${tr.name} ${t.extras?.[tr.id] != null ? `${t.extras[tr.id]} ${tr.unit}` : 'not logged yet'}${compact ? '' : ` [id ${tr.id}]`}`,
        )
        .join(', ')}.`
    : null;
  const heartLine = heartMealLine(food.heart);
  const check =
    [food.nutrients ? nutrientLines(food.nutrients, compact) : null, heartLine]
      .filter(Boolean)
      .join('\n') || null;
  const status = food.todayStatus ? `Diary today: ${food.todayStatus}.` : null;
  if (compact)
    return `FOOD DIARY\n${DIARY_RULE_COMPACT}\n${head}.${status ? `\n${status}` : ''}${tracked ? `\n${tracked}` : ''}${check ? `\n${check}` : ''}`;
  const lines = food.today.map(
    (f) =>
      `- [${f.id}] ${f.meal}: ${f.name}${f.quantity ? ` (${f.quantity}${f.accuracy === 'weighed' ? ', weighed' : ', estimated'})` : f.accuracy === 'weighed' ? ' (weighed)' : ' (estimated)'}${f.kcal != null ? ` · ${f.kcal} kcal` : ''}`,
  );
  return `FOOD TODAY (food diary, Food tab)\n${DIARY_RULE}\n${head}.${status ? `\n${status}` : ''}${tracked ? `\n${tracked}` : ''}${lines.length ? `\n${lines.join('\n')}` : '\nNothing logged yet today.'}${check ? `\n${check}` : ''}`;
}

const RECIPE_RULE = `RECIPES
When the user asks for a recipe or a meal idea they may want to keep, save it with create_recipe (they find it in the Recipes tab). Build it around what they asked for: every ingredient they name goes in, even if it does not fit their diet (mention it briefly). Allergies, intolerances, conditions and medications are hard limits (if you leave out a requested ingredient for that, tell the user clearly why); diet, approach and tastes (see what you remember) guide the rest, and it should suit their goals and lab results. When suggesting meals, prefer their favourite and most cooked recipes from SAVED RECIPES.`;

export function recipesSection(
  recipes: CoachContextInput['recipes'],
  compact: boolean | undefined,
): string | null {
  if (!recipes?.length) return null;
  const lines = recipes.slice(0, compact ? 6 : 20).map((r) => {
    const bits = [
      r.meal !== 'any' ? r.meal : null,
      r.favorite ? 'favourite' : null,
      r.cooked ? `cooked ${r.cooked}×` : null,
    ].filter(Boolean);
    return `- ${compact ? '' : `[${r.id}] `}${r.title}${bits.length ? ` (${bits.join(', ')})` : ''}`;
  });
  return `SAVED RECIPES (in the Recipes tab)\n${lines.join('\n')}`;
}

export function programsSection(programs: ProgramContext[] | undefined, compact?: boolean) {
  if (!programs?.length) return null;
  const lines = programs.map((p) => {
    const head = `- ${compact ? '' : `[${p.id}] `}"${p.title}"${p.goal ? ` — goal: ${p.goal}` : ''} · day ${p.day}${p.durationDays ? ` of ${p.durationDays}` : ''}${p.adherence7 != null ? ` · last 7 days ${p.adherence7}% of planned actions done` : ''}`;
    const items = p.items.map((i) => {
      const when =
        i.frequency === 'once'
          ? 'once'
          : i.perWeek
            ? `${i.perWeek} times a week, any days`
            : i.days
              ? `on ${i.days}`
              : 'daily';
      const today =
        i.frequency === 'once'
          ? i.done
            ? 'done'
            : 'not done yet'
          : i.scheduledToday === false
            ? 'not planned today'
            : i.perWeek && i.week
              ? `${i.week.done}/${i.perWeek} this week (Mon–Sun)${i.done ? `, done today${i.doneBy === 'auto' ? ' (from a workout)' : ''}` : ''}`
              : i.done
                ? `done today${i.doneBy === 'auto' ? ' (from a workout)' : ''}`
                : 'not done yet today';
      const facts = [when, today];
      if (i.recent)
        facts.push(
          i.perWeek
            ? `last 7 days ${i.recent.done} sessions`
            : `last 7 days ${i.recent.done}/${i.recent.scheduled} planned days`,
        );
      if (i.lastDone && !(i.done && i.frequency === 'daily')) facts.push(`last done ${i.lastDone}`);
      if (i.auto && !compact) facts.push(i.auto);
      return `  - ${compact ? '' : `[${i.id}] `}${i.title} (${facts.join('; ')})`;
    });
    return [head, ...items].join('\n');
  });
  return `ACTIVE PROGRAMS (ticks are saved day by day; judge progress on the last 7 days, not only today)\n${lines.join('\n')}`;
}

/** Totali di oggi parziali: il modello deve dire "finora" e l'ora dei dati. */
export function todayTotalsLine(at: number | null | undefined): string | null {
  if (!at) return null;
  const hhmm = new Date(at).toTimeString().slice(0, 5);
  return `TODAY'S TOTALS (steps, calories, distance…) were read from the health app at ${hhmm}: they are partial and keep growing during the day. Say "so far today" and use these numbers or get_metric, never older ones from the conversation.`;
}

export function composeSystemPrompt(full: CoachContextInput): string {
  const input: CoachContextInput = full.compact
    ? {
        ...full,
        memoryFacts: full.memoryFacts?.slice(0, 12),
        summaries: full.summaries?.slice(0, 2),
        journal: full.journal?.slice(0, 3),
        labs: full.labs?.slice(0, 3),
      }
    : full;
  const { coach, language } = input;
  const sections: (string | null)[] = [
    coachIdentity(coach, language),
    `APPROACH\n${MEDICAL_PROMPTS[coach.medicalApproach]}\n${dietGuideText(coach.nutritionApproaches, input.compact)}\n${TONE_PROMPTS[coach.tone]}`,
    SAFETY_RULES,
    profileSection(input.profile, input.now),
    goalSection(input.profile),
    input.memoryFacts?.length
      ? `WHAT YOU REMEMBER ABOUT THE USER (from previous conversations)\n${input.memoryFacts.map((f) => `- ${input.compact ? '' : `[${f.id}] `}${f.text}`).join('\n')}`
      : null,
    input.summaries?.length
      ? `SUMMARIES OF PREVIOUS CONVERSATIONS\n${input.summaries.map((s) => `- ${s.date}: ${s.text}`).join('\n')}`
      : null,
    insightsSection(input.insights, input.anomalies),
    // I modelli sul telefono hanno poco contesto: bastano le osservazioni già calcolate.
    input.compact && input.insights?.lines.length ? null : metricsSection(input.metrics, []),
    extraMeasuresSection(input.extras, input.cycle),
    labsSection(input.labs),
    recordsSection(input.records, input.compact),
    journalSection(input.journal),
    programsSection(input.programs, input.compact),
    recipesSection(input.recipes, input.compact),
    foodSection(input.food, input.compact),
    dataAvailabilitySection(input),
    ANSWER_GUIDE,
    // Il modello sul telefono ha il prompt al limite: la regola completa solo nel cloud.
    input.compact ? null : EVIDENCE_RULE,
    // Il modello sul telefono non scrive direttive: la regola serve ai modelli cloud.
    input.compact ? null : FORMAT_RULE,
    // Il modello sul telefono non ha tool: niente regole sul diario.
    input.compact ? null : JOURNAL_RULE,
    input.compact ? null : PROGRAM_RULE,
    input.compact ? null : RECIPE_RULE,
    input.compact ? null : FOOD_RULE,
    input.compact ? null : MEMORY_RULE,
    (input.memoryFacts?.length ?? 0) < 8 ? GETTING_TO_KNOW : null,
    todayTotalsLine(input.todayTotalsAt),
    `LANGUAGE: start in ${LANGUAGE_NAMES[language]}, then reply in the language of the user's latest message.`,
    `CURRENT DATE: ${localIsoDate(input.now)} ${input.now.toTimeString().slice(0, 5)}`,
  ];
  return sections.filter((s): s is string => !!s).join('\n\n');
}

/**
 * Riepilogo dei dati di salute da condividere con un'altra app (es. ChatGPT) quando l'utente lo
 * chiede: solo i dati calcolati dall'app, senza istruzioni, memoria o conversazioni del coach.
 */
export function composeShareSummary(input: CoachContextInput, header: string): string {
  const sections: (string | null)[] = [
    header,
    `DATE: ${localIsoDate(input.now)}`,
    profileSection(input.profile, input.now),
    goalSection(input.profile),
    insightsSection(input.insights, input.anomalies),
    metricsSection(input.metrics, []),
    extraMeasuresSection(input.extras, input.cycle),
    labsSection(input.labs),
    journalSection(input.journal),
    programsSection(input.programs, true),
    foodSection(input.food, true),
  ];
  return sections.filter((s): s is string => !!s).join('\n\n');
}

/**
 * Storico recente per il provider: ultimi N messaggi utente/assistente di testo,
 * iniziando sempre da un messaggio utente (requisito di alcuni provider).
 */
export function recentHistory(
  messages: { role: 'user' | 'assistant'; content: string }[],
  maxMessages = 20,
): ChatMessage[] {
  const slice = messages.filter((m) => m.content.trim()).slice(-maxMessages);
  const firstUser = slice.findIndex((m) => m.role === 'user');
  return firstUser === -1
    ? []
    : slice.slice(firstUser).map((m) => ({ role: m.role, content: m.content }));
}
