import type { AppSettings } from '@/config/settingsSchema';
import {
  foodRepository,
  getDb,
  healthDataRepository,
  healthQueries,
  notificationRepository,
  profileRepository,
  programRepository,
  type Db,
} from '@/db';
import { hasAccessNow } from '@/billing/accessStore';
import { loadFoodTargets } from '@/food/target';
import { defaultWaterTarget } from '@/food/water';
import i18n from '@/i18n';
import { localIsoDate } from '@/lib/dates';
import { useSettingsStore } from '@/store/settingsStore';

import { firstSentence, LEGACY_CHECKIN_PREFIX } from './digests';
import { pickNotification, type NotificationCandidate, type ProactiveInput } from './rules';
import {
  isSmartSkip,
  parseSmartNotification,
  slotFor,
  smartInstruction,
  type SmartContext,
  type SmartNotification,
} from './smart';

/**
 * Notifiche intelligenti guidate dai dati. Nessun orario fisso: dopo ogni sincronizzazione
 * (apertura, task in background, HealthKit che risveglia l'app quando arrivano nuovi dati)
 * le regole in `rules.ts` guardano cosa è cambiato; se c'è qualcosa che merita, l'AI scelta
 * dall'utente scrive UNA notifica LOCALE dai dati attuali, entro il budget giornaliero scelto
 * nelle impostazioni. Nessun server, nessun dato fuori dal telefono. Toccandola si apre il
 * coach con la domanda già pronta (`data.ask`).
 */

const DAY = 24 * 60 * 60 * 1000;

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Dati extra per le regole (acqua, cibo, allenamenti, peso, dati fermi): mai bloccanti. */
async function loadGoalInput(
  db: Db,
  now: Date,
  today: string,
  lastNightEnd: number | null,
): Promise<Partial<ProactiveInput>> {
  const to = now.getTime() + 1;
  const { settings } = useSettingsStore.getState();
  const profile = await profileRepository.getProfile(db);
  const water = (await healthQueries.dailyMetric(db, 'water', to - 7 * DAY, to)).days;
  const food = (await foodRepository.dailyTotals(db, today, today))[0];
  const targets = await loadFoodTargets(db, now).catch(() => null);
  const workouts = await healthDataRepository.workoutsBetween(db, to - DAY, to, 1);
  const weights = (await healthQueries.dailyMetric(db, 'weight', to - DAY, to)).days;
  const last = await db.getFirstAsync<{ at: number | null }>(
    `SELECT MAX(start_at) AS at FROM metrics WHERE type IN ('steps', 'heartRate', 'activeEnergy')`,
    [],
  );
  const lastDataAt = Math.max(last?.at ?? 0, lastNightEnd ?? 0) || null;
  return {
    waterToday: water.find((d) => d.day === today)?.value ?? 0,
    waterTarget: settings.food.waterTarget ?? defaultWaterTarget(profile.sex),
    waterTracked: water.length > 0,
    foodToday: food ? { count: food.count, protein: food.protein } : null,
    proteinTarget: targets?.protein?.grams ?? null,
    lastWorkout: workouts[0] ?? null,
    weighedToday: weights.some((d) => d.day === today),
    hasWeightGoal: profile.targetWeightKg != null,
    lastDataAt: settings.healthSourceConnectedAt != null ? lastDataAt : null,
  };
}

export async function loadProactiveInput(
  db: Db,
  now: Date,
): Promise<Omit<ProactiveInput, 'prefs'>> {
  const to = now.getTime() + 1;
  const today = localIsoDate(now);
  const from30 = to - 30 * DAY;
  const nights = (await healthDataRepository.nightsBetween(db, from30, to)).map((n) => ({
    day: n.day,
    asleepMin: n.asleepMin,
    endAt: n.endAt,
  }));
  const steps = (await healthQueries.dailyMetric(db, 'steps', to - 15 * DAY, to)).days;
  const past = steps.filter((d) => d.day < today);
  const rhr = (await healthQueries.dailyMetric(db, 'restingHeartRate', from30, to)).days;
  const hrv = (await healthQueries.dailyMetric(db, 'hrv', from30, to)).days;
  const cut7 = localIsoDate(new Date(to - 7 * DAY));
  const last7 = (xs: { day: string; value: number }[]) =>
    avg(xs.filter((d) => d.day > cut7).map((d) => d.value));
  const goals = await loadGoalInput(db, now, today, nights.at(-1)?.endAt ?? null).catch(
    (e: unknown) => {
      if (__DEV__) console.warn('[proactive] dati degli obiettivi non letti', e);
      return {};
    },
  );
  return {
    now,
    today,
    nights,
    stepsToday: steps.find((d) => d.day === today)?.value ?? null,
    steps7: avg(past.slice(-7).map((d) => d.value)),
    stepsPrev7: past.length >= 14 ? avg(past.slice(-14, -7).map((d) => d.value)) : null,
    rhr7: last7(rhr),
    rhr30: avg(rhr.map((d) => d.value)),
    hrv7: last7(hrv),
    hrv30: avg(hrv.map((d) => d.value)),
    baselineDays: Math.min(rhr.length, hrv.length || rhr.length),
    ...goals,
    sent: await notificationRepository.recentNotifications(db, to - 8 * DAY),
  };
}

/** Testi tradotti della notifica e domanda da porre al coach quando la si tocca. */
export function notificationText(c: NotificationCandidate) {
  const t = i18n.t.bind(i18n) as (key: string, opts?: Record<string, unknown>) => string;
  const locale = i18n.language;
  const p: Record<string, unknown> = { ...c.params };
  for (const k of ['steps', 'usual', 'ml', 'target'] as const)
    if (typeof p[k] === 'number') p[k] = (p[k] as number).toLocaleString(locale);
  const variant = typeof c.params.variant === 'string' ? `_${c.params.variant}` : '';
  return {
    title: t(`proactive.${c.kind}.title`, p),
    body: t(`proactive.${c.kind}.body${variant}`, p),
    ask: t(`proactive.${c.kind}.ask`, p),
  };
}

type NotificationsModule = typeof import('expo-notifications');

function notificationsModule(): NotificationsModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-notifications') as NotificationsModule;
}

const tr = (key: string, opts?: Record<string, unknown>) =>
  (i18n.t.bind(i18n) as (k: string, o?: Record<string, unknown>) => string)(key, opts);

/** Toglie i check-in a orario fisso programmati dalle versioni precedenti (fino a 1.47.x). */
async function cancelLegacyCheckins(Notifications: NotificationsModule): Promise<void> {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    pending
      .filter((n) => n.identifier.startsWith(LEGACY_CHECKIN_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
}

/** Istruzione del check-in del mattino; i check-in recenti servono a non ripetersi. */
export function morningInstruction(recent: { id: string; text: string }[]): string {
  const past = recent.length
    ? `\n\nRECENT CHECK-INS (do not repeat their advice; pick a different focus or build on them):\n${recent
        .map(
          (r) => `- ${r.id.replace('morning:', '')}: ${r.text.replace(/\s+/g, ' ').slice(0, 400)}`,
        )
        .join('\n')}`
    : '';
  return `Write my morning check-in for today.
1. Start with how I slept and recovered last night (sleep, resting heart rate, HRV compared with my usual): one or two sentences with the numbers.
2. Then think about me as a person, not a generic user: my goals, conditions, medications, diet and approach, lab results, my journal (mood, energy, symptoms and notes of the last days, especially yesterday), my active programs and what you remember about my routine and preferences.
3. Give 2–3 actions for TODAY, each explicitly tied to one of those things ("since your goal is…", "you wrote yesterday that…", "your LDL is…", "for your program…"). No generic sleep-hygiene or wellness tips that would fit anyone.
4. If it fits, end with one short question to learn something that would help you coach me better.
Max 140 words, warm and direct, in my language.
The FIRST sentence must be a self-contained summary under 110 characters, plain text without markdown: it is shown in the notification. Reply with the text only: never wrap it in ::: blocks, canvas or document directives, tags or citation markers.${past}`;
}

const ANALYSIS_TIMEOUT_MS = 25_000;

/**
 * Notte appena sincronizzata: il coach (AI scelta dall'utente) prepara il check-in del mattino
 * come conversazione. La notifica ne mostra la prima frase; toccandola si apre l'analisi.
 */
async function prepareMorningCheckin(
  db: Db,
  settings: AppSettings,
  now: Date,
): Promise<string | null> {
  const id = `morning:${localIsoDate(now)}`;
  const existing = await programRepository.getCheckin(db, id);
  if (existing?.summary) return id;
  if (!settings.ai.provider || !settings.ai.model) return null;
  const { generateCheckin } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/coach/chatEngine') as typeof import('@/coach/chatEngine');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANALYSIS_TIMEOUT_MS);
  try {
    const title = tr('proactive.checkin.conversationTitle', {
      date: now.toLocaleDateString(i18n.language, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    });
    const recent = await programRepository.recentCheckinTexts(db, 3);
    const res = await generateCheckin(
      settings,
      title,
      morningInstruction(recent),
      controller.signal,
    );
    await programRepository.saveCheckin(db, id, res.conversationId, firstSentence(res.text));
    return id;
  } catch (e) {
    if (__DEV__) console.warn('[proactive] analisi del mattino non riuscita', e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Notifiche scritte dall'AI ────────────────────────────────────────────────

const SMART_TIMEOUT_MS = 25_000;

/** Notifiche e check-in degli ultimi giorni, per non ripetere argomento e consiglio. */
async function loadRecent(
  db: Db,
  sent: { kind: string; sentAt: number; topic?: string | null; body?: string | null }[],
  now: Date,
): Promise<SmartContext['recent']> {
  const fromSent = sent
    .filter((s) => s.body)
    .map((s) => ({ topic: s.topic ?? s.kind, body: s.body!, at: s.sentAt }));
  const checkins = await programRepository.recentCheckinSummaries(db, now.getTime() - 4 * DAY);
  const fromCheckins = checkins
    .filter((c) => !c.id.startsWith(SKIP_PREFIX))
    .map((c) => {
      const smart = c.summary.startsWith('{') ? parseSmartNotification(c.summary) : null;
      return {
        topic: smart?.topic ?? c.id.split(':')[0],
        body: smart?.body ?? c.summary,
        at: c.createdAt,
      };
    });
  return [...fromSent, ...fromCheckins].sort((a, b) => b.at - a.at);
}

/**
 * Una notifica scritta dall'AI scelta dall'utente (sul telefono o con la sua chiave), dagli
 * stessi dati del coach. 'skip' = l'AI ritiene che non valga la pena; null = AI non
 * configurata, lenta o formato sbagliato (resta il testo fisso).
 */
async function composeSmart(
  db: Db,
  settings: AppSettings,
  ctx: Omit<SmartContext, 'recent'>,
  sent: ProactiveInput['sent'],
): Promise<SmartNotification | 'skip' | null> {
  if (!settings.ai.provider || !settings.ai.model) return null;
  const { completeOnce } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@/coach/chatEngine') as typeof import('@/coach/chatEngine');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SMART_TIMEOUT_MS);
  try {
    const recent = await loadRecent(db, sent, ctx.now);
    const text = await completeOnce(
      settings,
      smartInstruction({ ...ctx, recent }),
      controller.signal,
      { refresh: false },
    );
    if (ctx.allowSkip && isSmartSkip(text)) return 'skip';
    return parseSmartNotification(text);
  } catch (e) {
    if (__DEV__) console.warn('[proactive] notifica AI non riuscita', e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Il motivo di un avviso, in inglese per l'AI (è un indizio, non l'argomento). */
export function triggerFor(c: NotificationCandidate): string {
  const p = c.params;
  switch (c.kind) {
    case 'morning':
      return `last night's sleep just synced (${p.duration} asleep)`;
    case 'recovery':
      return `recovery signal: resting heart rate ${p.rhrUp} bpm above my 30-day average, HRV ${p.hrvDown}% below it`;
    case 'sleepDebt':
      return `sleep debt: ${p.count} of my last ${p.total} nights under 6 hours`;
    case 'activity':
      return `I am well behind my usual activity for this time of day (steps so far ${p.steps}, usually ${p.usual} in a full day)`;
    case 'stepsWin':
      return `great activity day: ${p.steps} steps so far, usually ${p.usual} (celebrate it and link it to my goals)`;
    case 'water':
      return `water so far ${p.ml} ml of my ${p.target} ml target`;
    case 'protein':
      return `protein so far ${p.grams} g, about ${p.missing} g short of my target with dinner still ahead`;
    case 'workout':
      return `I just finished a workout (${p.activity}, ${p.minutes} min): recovery, food or hydration`;
    case 'weight':
      return 'I just logged a new weight: comment on the trend towards my weight goal';
    case 'dataGap':
      return `no new health data for ${p.days} days (watch not worn or sync stopped)`;
    case 'weekly':
      return 'Sunday: a short read of my week and one goal for next week';
    default:
      return c.kind;
  }
}

/** Id scartati oggi dall'AI: salvati come check-in per non richiederli a ogni sincronizzazione. */
const SKIP_PREFIX = 'skip:';

async function skippedToday(db: Db, today: string): Promise<Set<string>> {
  const rows = await programRepository.recentCheckinSummaries(
    db,
    new Date(`${today}T00:00:00`).getTime(),
  );
  return new Set(rows.filter((r) => r.id.startsWith(SKIP_PREFIX)).map((r) => r.id.slice(5)));
}

let running = false;
let rerun = false;

/**
 * Dopo ogni sincronizzazione (e all'apertura): se i dati nuovi meritano una notifica e c'è
 * ancora budget per oggi, la scrive con l'AI e la invia subito.
 */
export async function runProactiveCheck(db: Db, now = new Date()): Promise<string | null> {
  if (running) {
    // Dati appena sincronizzati mentre un controllo è in corso: si ripete subito dopo.
    rerun = true;
    return null;
  }
  running = true;
  try {
    const { settings } = useSettingsStore.getState();
    if (!settings.onboardingCompleted) return null;
    const Notifications = notificationsModule();
    await cancelLegacyCheckins(Notifications).catch(() => undefined);
    if (settings.proactivity.mode !== 'proactive') return null;
    // Prova finita senza acquisto: niente notifiche del coach.
    if (!(await hasAccessNow(true))) return null;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return null;

    const base = { ...(await loadProactiveInput(db, now)), prefs: settings.proactivity };
    const pick = pickNotification(base, await skippedToday(db, base.today));
    if (!pick) return null;

    let text: { title: string; body: string; ask: string } | null = null;
    let topic: string = pick.kind;
    let checkinId: string | null = null;

    // Mattino: il check-in completo del coach, aperto toccando la notifica.
    if (pick.kind === 'morning') {
      checkinId = await prepareMorningCheckin(db, settings, now);
      const ready = checkinId ? await programRepository.getCheckin(db, checkinId) : null;
      if (ready?.summary)
        text = {
          title: tr('proactive.morning.title'),
          body: ready.summary,
          ask: tr('proactive.morning.ask'),
        };
    }

    if (!text) {
      // L'AI scrive dai dati attuali; per le spinte minori può decidere di non disturbare.
      const smart = await composeSmart(
        db,
        settings,
        { slot: slotFor(now), now, trigger: triggerFor(pick), allowSkip: pick.priority < 2 },
        base.sent,
      );
      if (smart === 'skip') {
        await programRepository.saveCheckin(db, `${SKIP_PREFIX}${pick.id}`, null, 'skip');
        return null;
      }
      if (smart) topic = smart.topic;
      text = smart ?? notificationText(pick);
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: text.title,
        body: text.body,
        data: {
          ask: text.ask,
          kind: pick.kind,
          // Toccandola, il testo diventa il primo messaggio del coach in chat.
          nid: pick.id,
          title: text.title,
          body: text.body,
          ...(checkinId ? { checkinId } : {}),
        },
      },
      trigger: null,
    });
    await notificationRepository.logNotification(db, {
      id: pick.id,
      kind: pick.kind,
      sentAt: now.getTime(),
      topic,
      body: text.body,
    });
    return pick.id;
  } catch (e) {
    // Mai bloccare la sincronizzazione per una notifica.
    if (__DEV__) console.warn('[proactive]', e);
    return null;
  } finally {
    running = false;
    if (rerun) {
      rerun = false;
      void runProactiveCheck(db);
    }
  }
}

/** Ricontrolla subito (es. dopo aver cambiato le impostazioni o spuntato azioni). */
export async function refreshCheckins(): Promise<void> {
  try {
    await runProactiveCheck(await getDb());
  } catch {
    // ignorato
  }
}

/** Chiede il permesso una volta, se il coach è in modalità proattiva. */
export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const Notifications = notificationsModule();
    const perm = await Notifications.getPermissionsAsync();
    if (perm.granted) return true;
    if (!perm.canAskAgain) return false;
    const req = await Notifications.requestPermissionsAsync();
    return req.granted;
  } catch {
    return false;
  }
}
