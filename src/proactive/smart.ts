/**
 * Notifiche scritte dall'AI.
 *
 * Prima ogni avviso era un testo fisso con un numero (spesso i passi). Ora, quando l'app ha tempo
 * di lavorare (all'apertura, nel task in background, quando HealthKit la risveglia), l'AI scelta
 * dall'utente legge gli stessi dati del coach e scrive UNA notifica: sceglie l'argomento più utile
 * in quel momento, evita quelli delle notifiche recenti e, se i dati non bastano, fa una domanda
 * mirata. Se l'AI non risponde in tempo resta il testo fisso.
 */

import { stripModelArtifacts } from '@/ai/cleanText';

export const SMART_TOPICS = [
  'sleep',
  'recovery',
  'heart',
  'nutrition',
  'hydration',
  'activity',
  'workout',
  'programs',
  'mood',
  'labs',
  'weight',
  'cycle',
  'question',
] as const;
export type SmartTopic = (typeof SMART_TOPICS)[number];

export type SmartSlot = 'morning' | 'afternoon' | 'evening';

export interface SmartNotification {
  title: string;
  body: string;
  /** Domanda (in prima persona) che il coach riceve toccando la notifica. */
  ask: string;
  topic: SmartTopic;
}

export interface SmartContext {
  slot: SmartSlot;
  now: Date;
  /** Perché si scrive adesso (es. "resting heart rate +4 bpm vs usual"): un indizio, non l'argomento. */
  trigger?: string | null;
  /** Notifiche e check-in recenti (dal più recente), da non ripetere. */
  recent: { topic?: string | null; body: string; at: number }[];
  /** L'AI può rispondere {"skip":true} se non c'è niente di davvero utile da dire. */
  allowSkip?: boolean;
}

/** Risposta dell'AI: niente notifica, questa volta. */
export const SMART_SKIP = 'skip' as const;

const SLOT_HINT: Record<SmartSlot, string> = {
  morning: 'Morning: how last night and recovery went, and one focus for today that fits my goals.',
  afternoon:
    'Afternoon: something still useful to adjust today (meals so far, water, a program action, energy, a short break), not a recap.',
  evening:
    'Evening: a short read of my day (food vs my targets, activity, programs, mood) and one thing for tonight or tomorrow morning.',
};

const LIMITS = { title: 40, body: 150, ask: 160 };

/** Istruzione per l'AI: analisi dei dati attuali, argomento vario, domanda se mancano dati. */
export function smartInstruction(ctx: SmartContext): string {
  const time = ctx.now.toTimeString().slice(0, 5);
  const recent = ctx.recent.slice(0, 8);
  const recentLines = recent.length
    ? recent
        .map(
          (r) =>
            `- ${new Date(r.at).toISOString().slice(0, 16).replace('T', ' ')}${r.topic ? ` [${r.topic}]` : ''}: ${r.body.replace(/\s+/g, ' ').slice(0, 160)}`,
        )
        .join('\n')
    : '- none';
  return `Write ONE push notification for me, now (${time}).
${SLOT_HINT[ctx.slot]}${ctx.trigger ? `\nWhy now: ${ctx.trigger}. Treat it as a hint: if something else in my data matters more right now, write about that instead.` : ''}

How to choose:
1. First analyse my CURRENT data in the context (today and the last days: sleep, resting heart rate, HRV, food diary vs my targets, protein, sugar, water, heart rate after meals, workouts, active programs and what is still to do today, journal mood/energy/symptoms, lab results, weight goal, cycle) and what you remember about me.
2. Pick the single most useful, specific observation for me right now. Prefer a concrete link between two things ("your HRV dropped on the days you ate late", "you are 40 g short of protein and dinner is your last chance") over generic advice.
3. Vary the topic: do not reuse the topic or the advice of these recent notifications unless something changed a lot:
${recentLines}
4. Steps are only one option among many: mention steps only if they are clearly the most relevant thing today.
5. If my data is missing, stale or too thin for a real insight, ask ONE smart, specific question that would help you coach me (about sleep, food, energy, symptoms, a goal), with topic "question".
6. Use real numbers from my data. Never invent data. No diagnosis, no medication advice, no guilt or moralizing.${ctx.allowSkip ? '\n7. I get only a few notifications a day. If nothing in my data is genuinely useful or important to say right now (the trigger is minor and nothing else stands out), reply exactly {"skip":true} and nothing else.' : ''}

Reply ONLY with JSON, no other text:
{"topic":"${SMART_TOPICS.join('|')}","title":"max ${LIMITS.title} characters","body":"max ${LIMITS.body} characters, one or two sentences, self-contained, no markdown","ask":"the question I would ask you when I tap it, first person, max ${LIMITS.ask} characters"}
Write title, body and ask in my language, as plain text: no Markdown, no ::: blocks, directives, tags or citation markers.`;
}

const clean = (s: unknown, max: number): string => {
  if (typeof s !== 'string') return '';
  const t = stripModelArtifacts(s)
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= max) return t;
  // Taglio a parola, con i puntini.
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
};

function parseJson(text: string): Record<string, unknown> | null {
  const match = stripModelArtifacts(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** L'AI ha deciso che non vale la pena di inviare una notifica adesso. */
export function isSmartSkip(text: string): boolean {
  return parseJson(text)?.skip === true;
}

/** Legge la risposta dell'AI (anche dentro ```json … ```); null se non è utilizzabile. */
export function parseSmartNotification(text: string): SmartNotification | null {
  const raw = parseJson(text);
  if (!raw) return null;
  const title = clean(raw.title, LIMITS.title);
  const body = clean(raw.body, LIMITS.body);
  const ask = clean(raw.ask, LIMITS.ask);
  if (!title || body.length < 12 || !ask) return null;
  const topic = SMART_TOPICS.includes(raw.topic as SmartTopic)
    ? (raw.topic as SmartTopic)
    : 'question';
  return { title, body, ask, topic };
}

/** Fascia della giornata per l'istruzione, in base all'orario. */
export function slotFor(now: Date): SmartSlot {
  const h = now.getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}
