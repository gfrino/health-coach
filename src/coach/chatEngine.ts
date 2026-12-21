import { stripModelArtifacts } from '@/ai/cleanText';
import { AIError, toAIError } from '@/ai/errors';
import { getApiKey } from '@/ai/keyStore';
import { usesPcc } from '@/ai/providers/device';
import { getProvider, PROVIDERS } from '@/ai/registry';
import type { ChatMessage, SendResult, Usage } from '@/ai/types';
import type { AppSettings } from '@/config/settingsSchema';
import {
  conversationRepository,
  getDb,
  healthQueries,
  labReportRepository,
  memoryRepository,
  profileRepository,
  recipeRepository,
  foodRepository,
  type Db,
} from '@/db';
import type { MessageAttachment, StoredMessage } from '@/db/repositories/conversationRepository';
import { loadAttachmentContent } from '@/records/attachmentContent';
import { fileTypeOf } from '@/records/fileMeta';
import { resolveLanguage, deviceLanguageCodes } from '@/i18n';
import { DAY_MS, localIsoDate } from '@/lib/dates';
import { diaryStatus, diaryStatusLine } from '@/food/diaryStatus';
import { analyzeHeartMeals } from '@/food/heartResponse';
import { loadFoodTargets } from '@/food/target';
import { addDays, buildNutrientReport } from '@/food/nutrientReport';
import { ageFrom } from '@/food/references';
import { trackerPromptName } from '@/food/trackers';
import { loadWeightGoal, weightGoalLines } from '@/goals/progress';
import { loadProgramContext } from '@/programs/summary';
import { getTodayTotalsAt } from '@/sources/freshness';

import {
  composeShareSummary,
  composeSystemPrompt,
  recentHistory,
  type CoachContextInput,
  type FoodContext,
} from './context';
import { LANGUAGE_NAMES } from './prompts';
import { loadCycle, loadExtraMeasures } from './extraMeasures';
import { buildHealthSnapshot } from './snapshot';
import { COACH_TOOLS, executeTool } from './tools';

const MAX_TOOL_ROUNDS = 5;
/**
 * Dati freschi prima di ogni risposta: i totali di oggi (passi, calorie…) si rileggono sempre
 * con una query veloce, attesa al massimo qualche secondo; la sincronizzazione completa (sonno,
 * frequenza cardiaca, allenamenti) parte in parallelo se l'ultima ha più di 2 minuti, e si
 * aspetta solo un attimo.
 */
const TODAY_MAX_WAIT_MS = 5000;
const FULL_SYNC_MAX_WAIT_MS = 2500;
const FULL_SYNC_MIN_INTERVAL_MS = 2 * 60 * 1000;
const PREFETCH_MIN_INTERVAL_MS = 60 * 1000;

const within = (p: Promise<unknown>, ms: number) =>
  Promise.race([p, new Promise((resolve) => setTimeout(resolve, ms))]);

/**
 * All'apertura della chat: avvia subito la lettura dei dati (totali di oggi, allenamenti recenti,
 * sincronizzazione completa) senza aspettarla, così quando l'utente scrive i dati sono già lì e
 * non deve sincronizzare a mano.
 */
export function prefetchHealthData(): void {
  try {
    const { refreshTodayTotals, syncHealthData } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/sources/syncService') as typeof import('@/sources/syncService');
    void refreshTodayTotals();
    void syncHealthData({ minIntervalMs: PREFETCH_MIN_INTERVAL_MS });
  } catch {
    // Sorgente non disponibile: nessun aggiornamento.
  }
}

/** Aggiorna i dati di salute prima di rispondere (usato da chat e voce). */
export async function refreshHealthData(): Promise<void> {
  try {
    // Import pigro: il motore della chat resta indipendente dai moduli nativi di salute.
    const { refreshTodayTotals, syncHealthData } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/sources/syncService') as typeof import('@/sources/syncService');
    const full = syncHealthData({ minIntervalMs: FULL_SYNC_MIN_INTERVAL_MS });
    await within(refreshTodayTotals(), TODAY_MAX_WAIT_MS);
    await within(full, FULL_SYNC_MAX_WAIT_MS);
  } catch {
    // Dati non aggiornati: si risponde con quelli già presenti.
  }
}

export interface TurnCallbacks {
  /** Testo completo dell'assistente finora (già concatenato). */
  onText?: (text: string) => void;
  /** Il modello sta consultando i dati locali. */
  onToolUse?: (toolName: string) => void;
  signal?: AbortSignal;
}

export interface TurnResult {
  assistantMessageId: string;
  text: string;
  usage: Usage;
}

export async function buildSystemPrompt(
  db: Db,
  settings: AppSettings,
  now: Date,
  /** compact: true forza il prompt ridotto (ripiego dell'AI di Apple sul telefono). */
  options: { compact?: boolean } = {},
): Promise<string> {
  return composeSystemPrompt(await loadCoachContextInput(db, settings, now, options));
}

/**
 * Riepilogo dei dati da condividere con un'altra app (es. ChatGPT), su richiesta dell'utente:
 * gli stessi dati calcolati dall'app che vede il coach, senza istruzioni né memoria del coach.
 */
export async function buildShareSummary(
  db: Db,
  settings: AppSettings,
  now: Date,
  header: string,
): Promise<string> {
  return composeShareSummary(
    await loadCoachContextInput(db, settings, now, { compact: false }),
    header,
  );
}

/** Dati del contesto del coach (profilo, misure, esami, diario, programmi, cibo…). */
export async function loadCoachContextInput(
  db: Db,
  settings: AppSettings,
  now: Date,
  options: { compact?: boolean } = {},
): Promise<CoachContextInput> {
  const [
    profile,
    memoryFacts,
    summaries,
    snapshot,
    journal,
    reports,
    programs,
    latest,
    extras,
    cycle,
    recipeList,
    weightGoal,
  ] = await Promise.all([
    profileRepository.loadProfileContext(db),
    memoryRepository.listFacts(db),
    healthQueries.recentSummaries(db, 5),
    buildHealthSnapshot(db, now),
    healthQueries.journalRange(db, now.getTime() - 7 * DAY_MS, now.getTime() + 1, 7),
    labReportRepository.listReports(db),
    loadProgramContext(db, now),
    labReportRepository.latestResults(db),
    loadExtraMeasures(db, now),
    loadCycle(db, now),
    recipeRepository.listRecipes(db),
    loadWeightGoal(db, now).catch(() => null),
  ]);
  const food = await loadFoodContext(db, settings, now);
  const records = reports.map((r) => ({
    id: r.id,
    title: r.title,
    date: r.reportDate,
    kind: fileTypeOf(r.mimeType)?.kind ?? 'document',
    summary: r.summary,
  }));
  // AI di Apple sul telefono: poco contesto, prompt ridotto. Con Private Cloud Compute (32K) no.
  const compact =
    options.compact ??
    (settings.ai.provider === 'device' && !(await usesPcc(settings.ai.pcc !== false)));
  // Ultimo valore di ogni esame; sul telefono (poco contesto) solo quelli fuori intervallo.
  const labs = latest
    .filter((l) => !compact || labReportRepository.outOfRange(l))
    .slice(0, compact ? 8 : 60)
    .map((l) => ({
      name: l.name,
      value: l.value ?? l.valueText ?? '',
      unit: l.unit,
      refLow: l.refLow,
      refHigh: l.refHigh,
      date: l.measuredAt,
    }));
  return {
    coach: settings.coach,
    language: resolveLanguage(settings.language, deviceLanguageCodes()),
    profile: { ...profile, weightGoal: weightGoal ? weightGoalLines(weightGoal) : null },
    memoryFacts: memoryFacts.map((f) => ({ id: f.id, text: f.text })),
    summaries,
    metrics: snapshot.metrics,
    anomalies: snapshot.anomalies,
    insights: snapshot.insights,
    journal,
    records,
    labs,
    programs,
    extras,
    cycle,
    recipes: recipeList.map((r) => ({
      id: r.id,
      title: r.title,
      meal: r.meal,
      favorite: r.favorite,
      cooked: r.cookedCount,
    })),
    food,
    todayTotalsAt: getTodayTotalsAt(),
    now,
    compact,
  };
}

/** Diario alimentare per il coach: voci di oggi, media degli ultimi giorni, obiettivo dell'app. */
/** Battito e pasti negli ultimi 30 giorni: al modello vanno solo medie e legami chiari. */
async function loadHeartMeals(db: Db, now: Date): Promise<FoodContext['heart']> {
  const to = now.getTime();
  const from = to - 30 * 24 * 60 * 60_000;
  const [meals, hr, hrv] = await Promise.all([
    foodRepository.listBetween(db, from, to),
    healthQueries.metricSamples(db, 'heartRate', from - 3 * 60 * 60_000, to),
    healthQueries.metricSamples(db, 'hrv', from - 3 * 60 * 60_000, to),
  ]);
  if (!meals.length || !hr.length) return null;
  const a = analyzeHeartMeals(meals, hr, hrv);
  if (!a.used) return null;
  return {
    meals: a.used,
    avgHrDelta: a.avgHrDelta,
    avgHrvDelta: a.avgHrvDelta,
    links: a.correlations
      .filter((c) => c.confidence === 'clear' && c.r != null)
      .map((c) => ({ nutrient: c.nutrient, target: c.target, r: c.r! })),
  };
}

async function loadFoodContext(
  db: Db,
  settings: AppSettings,
  now: Date,
): Promise<FoodContext | null> {
  const today = localIsoDate(now);
  const from = addDays(today, -365);
  const [entries, yearAll, targets, profile, heart, meals, metas] = await Promise.all([
    foodRepository.listDay(db, today),
    foodRepository.dailyTotals(db, from, today),
    loadFoodTargets(db, now).catch(() => ({ calories: null, protein: null })),
    profileRepository.getProfile(db),
    loadHeartMeals(db, now).catch(() => null),
    foodRepository.mealsByDay(db, from, today),
    foodRepository.listDayMeta(db, from, today),
  ]);
  // Stato del diario per giorno: le medie usano solo le giornate complete, così un diario a
  // metà non diventa "ha mangiato poco".
  const metaByDay = new Map(metas.map((m) => [m.day, m]));
  const statusOf = (day: string) =>
    diaryStatus(
      meals.get(day) ?? [],
      metaByDay.get(day) ?? null,
      day === today ? now.getHours() : undefined,
    );
  const year = yearAll.filter((d) => d.day === today || statusOf(d.day).complete);
  const weekAgo = addDays(today, -7);
  const pastAll = yearAll.filter((d) => d.day < today && d.day >= weekAgo);
  const past = pastAll.filter((d) => statusOf(d.day).complete);
  const todayStatus = statusOf(today);
  const trackers = settings.food.trackers ?? [];
  if (!entries.length && !pastAll.length && !trackers.length) return null;
  const estimated = targets.calories;
  const custom = settings.food.calorieTarget;
  const kcal = custom ?? estimated?.kcal ?? null;
  const nutrients = buildNutrientReport(
    year,
    trackers,
    { sex: profile.sex, age: ageFrom(profile.birthDate, today), kcal },
    today,
    settings.food.goals,
  );
  return {
    nutrients: nutrients.trends.length ? nutrients : null,
    heart,
    trackers: trackers.map((tr) => ({ id: tr.id, name: trackerPromptName(tr), unit: tr.unit })),
    today: entries.map((e) => ({
      id: e.id,
      meal: e.meal,
      name: e.name,
      quantity: e.quantity,
      kcal: e.calories,
      accuracy: e.accuracy,
    })),
    todayTotals: foodRepository.totals(entries),
    todayStatus: diaryStatusLine(todayStatus, true),
    avg7: past.length
      ? {
          calories: Math.round(past.reduce((a, d) => a + d.calories, 0) / past.length),
          days: past.length,
          incomplete: pastAll.length - past.length,
        }
      : null,
    incomplete7: pastAll.length - past.length,
    target: custom
      ? { kcal: custom, custom: true }
      : estimated
        ? { kcal: estimated.kcal, custom: false, paceKgWeek: estimated.paceKgWeek }
        : null,
    protein: targets.protein
      ? { grams: targets.protein.grams, perKg: targets.protein.perKg }
      : null,
  };
}

export async function resolveAI(settings: AppSettings) {
  const { provider: providerId, model } = settings.ai;
  if (!providerId || !model) throw new AIError('invalid_key', 'Provider AI non configurato');
  const apiKey = PROVIDERS[providerId].requiresKey ? await getApiKey(providerId) : '';
  if (apiKey === null || (PROVIDERS[providerId].requiresKey && !apiKey)) {
    throw new AIError('invalid_key', 'Chiave API mancante');
  }
  return { providerId, model, apiKey, provider: getProvider(providerId) };
}

/**
 * Esegue una richiesta al modello con il ciclo di tool call locale.
 * `onText` riceve il testo cumulativo (anche attraverso più round di tool).
 */
/** Prompt ridotto per quando l'AI di Apple ripiega da Private Cloud Compute al telefono. */
function appleFallback(db: Db, settings: AppSettings) {
  return settings.ai.provider === 'device'
    ? () => buildSystemPrompt(db, settings, new Date(), { compact: true })
    : undefined;
}

async function runWithTools(
  db: Db,
  settings: AppSettings,
  system: string,
  history: ChatMessage[],
  cb: TurnCallbacks,
): Promise<{ text: string; usage: Usage }> {
  const { provider, model, apiKey } = await resolveAI(settings);
  const tools = provider.supportsTools(model) ? COACH_TOOLS : undefined;
  const messages = [...history];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let text = '';

  for (let round = 0; ; round++) {
    const prefix = text ? `${text}\n\n` : '';
    let roundText = '';
    const result: SendResult = await provider.sendMessage(
      { system, tools, fallbackSystem: appleFallback(db, settings) },
      messages,
      {
        apiKey,
        model,
        signal: cb.signal,
        onToken: (delta) => {
          roundText += delta;
          cb.onText?.(stripModelArtifacts(prefix + roundText));
        },
      },
    );
    usage.inputTokens += result.usage.inputTokens;
    usage.outputTokens += result.usage.outputTokens;
    if (result.text) text = prefix + result.text;

    if (result.stopReason === 'refusal' && !result.text) throw new AIError('refused');

    const wantsTools = result.toolCalls.length > 0 && result.stopReason !== 'max_tokens';
    if (!wantsTools || round >= MAX_TOOL_ROUNDS) break;

    messages.push({
      role: 'assistant',
      content: result.text,
      toolCalls: result.toolCalls,
      raw: result.raw,
    });
    const requested: MessageAttachment[] = [];
    for (const call of result.toolCalls) {
      cb.onToolUse?.(call.name);
      const outcome = await executeTool(db, call);
      messages.push({
        role: 'tool',
        toolCallId: call.id,
        toolName: call.name,
        content: outcome.content,
        isError: outcome.isError,
      });
      if (outcome.attachment) requested.push(outcome.attachment);
    }
    // Documenti aperti con read_document: il contenuto (PDF, foto, testo) arriva subito dopo.
    if (requested.length) messages.push(await documentMessage(settings, requested));
  }
  return { text: stripModelArtifacts(text).trim(), usage };
}

/** Nota testuale sugli allegati: resta nella cronologia anche nei turni successivi. */
export function attachmentNote(attachments: MessageAttachment[]): string {
  return attachments.length
    ? `[Attached: ${attachments.map((a) => a.title).join(', ')} — saved in the user's health records]`
    : '';
}

/** Messaggio con il contenuto dei documenti della Cartella richiesti dal modello. */
async function documentMessage(
  settings: AppSettings,
  attachments: MessageAttachment[],
): Promise<ChatMessage> {
  const { provider, model } = await resolveAI(settings);
  const content = await loadAttachmentContent(attachments, {
    vision: provider.supportsVision(model),
    pdf: provider.id !== 'device',
    // PDF: il testo letto sul telefono basta e la risposta arriva molto prima.
    preferText: 'pdf',
  });
  const parts = [
    `Contents of the requested document(s) from the user's health records: ${attachments.map((a) => `"${a.title}"`).join(', ')}.`,
    ...content.texts.map((d) => `--- Document "${d.name}" ---\n${d.text}\n--- End of document ---`),
    content.unreadable.length
      ? `(Could not be read with the current AI model: ${content.unreadable.join(', ')}.)`
      : '',
  ].filter(Boolean);
  return {
    role: 'user',
    content: parts.join('\n\n'),
    images: content.images.length ? content.images : undefined,
    documents: content.documents.length ? content.documents : undefined,
  };
}

/** Cronologia per il provider; l'ultimo messaggio utente porta il contenuto degli allegati. */
async function buildHistory(
  settings: AppSettings,
  stored: StoredMessage[],
): Promise<ChatMessage[]> {
  const complete = stored.filter((m) => m.status === 'complete');
  const withNotes = complete.map((m) => ({
    role: m.role,
    content: [m.content, attachmentNote(m.attachments)].filter(Boolean).join('\n\n'),
  }));
  const history = recentHistory(withNotes);
  const lastStored = [...complete].reverse().find((m) => m.role === 'user');
  const lastIdx = history.map((m) => m.role).lastIndexOf('user');
  const last = history[lastIdx];
  if (!lastStored?.attachments.length || !last || last.role !== 'user') return history;

  const { provider, model } = await resolveAI(settings);
  const content = await loadAttachmentContent(lastStored.attachments, {
    vision: provider.supportsVision(model),
    pdf: provider.id !== 'device',
    // PDF: il testo letto sul telefono basta e la risposta arriva molto prima.
    preferText: 'pdf',
    // Referto già letto: bastano i valori estratti, il file lo apre read_document se serve.
    preferExtracted: true,
  });
  const extra = [
    ...content.texts.map((d) => `--- Document "${d.name}" ---\n${d.text}\n--- End of document ---`),
    content.unreadable.length
      ? `(You cannot read these attachments with the current AI model: ${content.unreadable.join(', ')}. Tell the user they are saved in their health records and that a cloud AI model in Settings can read them.)`
      : '',
  ].filter(Boolean);
  history[lastIdx] = {
    role: 'user',
    content: [last.content, ...extra].join('\n\n'),
    images: content.images.length ? content.images : undefined,
    documents: content.documents.length ? content.documents : undefined,
  };
  return history;
}

/**
 * Un turno di chat: salva il messaggio utente (se nuovo), crea il messaggio dell'assistente
 * in stato "streaming", lo aggiorna alla fine (o in errore, con codice per l'UI e "Riprova").
 */
export async function runCoachTurn(
  settings: AppSettings,
  conversationId: string,
  userText: string | null,
  cb: TurnCallbacks = {},
  attachments: MessageAttachment[] = [],
): Promise<TurnResult> {
  const db = await getDb();

  if (userText !== null) {
    await conversationRepository.addMessage(db, {
      conversationId,
      role: 'user',
      content: userText.trim(),
      attachments,
    });
    const conv = await conversationRepository.getConversation(db, conversationId);
    const title = userText.trim() || attachments[0]?.title;
    if (conv && !conv.title && title) {
      await conversationRepository.setConversationMeta(db, conversationId, {
        title: title.slice(0, 60),
      });
    }
  }

  const stored = await conversationRepository.listMessages(db, conversationId);
  const assistant = await conversationRepository.addMessage(db, {
    conversationId,
    role: 'assistant',
    content: '',
    status: 'streaming',
  });

  try {
    await refreshHealthData();
    const system = await buildSystemPrompt(db, settings, new Date());
    const history = await buildHistory(settings, stored);
    const { text, usage } = await runWithTools(db, settings, system, history, cb);
    await conversationRepository.finishMessage(db, assistant.id, {
      content: text,
      status: 'complete',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    });
    await conversationRepository.setConversationMeta(db, conversationId, {
      provider: settings.ai.provider ?? undefined,
      model: settings.ai.model ?? undefined,
    });
    return { assistantMessageId: assistant.id, text, usage };
  } catch (e) {
    const err = toAIError(e);
    // Solo codice, stato HTTP e messaggio del provider: mai chiavi né contenuti della chat.
    console.warn(
      `[coach] ${settings.ai.provider}/${settings.ai.model} → ${err.code}${err.status ? ` (HTTP ${err.status})` : ''}: ${err.message.slice(0, 300)}`,
    );
    await conversationRepository.finishMessage(db, assistant.id, {
      content: '',
      status: 'error',
      errorCode: err.code,
    });
    throw err;
  }
}

/** "Riprova": elimina la risposta fallita e rigenera a partire dall'ultimo messaggio utente. */
export async function retryLastTurn(
  settings: AppSettings,
  conversationId: string,
  cb: TurnCallbacks = {},
): Promise<TurnResult> {
  const db = await getDb();
  const messages = await conversationRepository.listMessages(db, conversationId);
  const last = messages.at(-1);
  if (last?.role === 'assistant' && last.status !== 'complete') {
    await conversationRepository.deleteMessage(db, last.id);
  }
  return runCoachTurn(settings, conversationId, null, cb);
}

const WELCOME_INSTRUCTION = `The user has just finished setting up the app. Write a short, personalised welcome message (max 120 words): introduce yourself by name, mention concretely what you already know about them from their profile and data (if anything), and suggest 2–3 ways you can help them reach their goals. End with one simple question.`;

/** Messaggio di benvenuto a fine onboarding: l'istruzione non viene salvata, solo la risposta. */
export async function generateWelcome(
  settings: AppSettings,
  cb: TurnCallbacks = {},
): Promise<string> {
  const db = await getDb();
  const conversationId = await conversationRepository.createConversation(db, {
    kind: 'welcome',
    provider: settings.ai.provider,
    model: settings.ai.model,
  });
  const assistant = await conversationRepository.addMessage(db, {
    conversationId,
    role: 'assistant',
    content: '',
    status: 'streaming',
  });
  try {
    const system = await buildSystemPrompt(db, settings, new Date());
    const { text, usage } = await runWithTools(
      db,
      settings,
      system,
      [{ role: 'user', content: WELCOME_INSTRUCTION }],
      cb,
    );
    await conversationRepository.finishMessage(db, assistant.id, {
      content: text,
      status: 'complete',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    });
  } catch (e) {
    // Il benvenuto è facoltativo: in caso di errore la conversazione resta vuota e si può scrivere subito.
    await conversationRepository.deleteMessage(db, assistant.id);
    throw toAIError(e);
  }
  return conversationId;
}

/** I modelli piccoli (sul telefono) a volte rispondono in inglese: la lingua va detta esplicitamente. */
export function languageLine(settings: AppSettings): string {
  const lang = LANGUAGE_NAMES[resolveLanguage(settings.language, deviceLanguageCodes())];
  return `\n\nWrite everything (titles, descriptions, lists, steps) in ${lang}.`;
}

/** Una richiesta senza tool né cronologia (es. generare un programma in JSON). */
export async function completeOnce(
  settings: AppSettings,
  instruction: string,
  signal?: AbortSignal,
  options: { refresh?: boolean } = {},
): Promise<string> {
  const db = await getDb();
  const { provider, model, apiKey } = await resolveAI(settings);
  // Le notifiche arrivano subito dopo una sincronizzazione: lì non serve rifarla.
  if (options.refresh !== false) await refreshHealthData();
  const system = await buildSystemPrompt(db, settings, new Date());
  const result = await provider.sendMessage(
    { system, fallbackSystem: appleFallback(db, settings) },
    [{ role: 'user', content: instruction + languageLine(settings) }],
    {
      apiKey,
      model,
      signal,
    },
  );
  if (result.stopReason === 'refusal' && !result.text) throw new AIError('refused');
  return stripModelArtifacts(result.text).trim();
}

/**
 * Check-in del coach (es. analisi del mattino): una conversazione nuova con solo la risposta
 * del coach, da aprire toccando la notifica. L'istruzione non viene salvata.
 */
export async function generateCheckin(
  settings: AppSettings,
  title: string,
  instruction: string,
  signal?: AbortSignal,
): Promise<{ conversationId: string; text: string }> {
  const db = await getDb();
  const system = await buildSystemPrompt(db, settings, new Date());
  const { text, usage } = await runWithTools(
    db,
    settings,
    system,
    [{ role: 'user', content: instruction + languageLine(settings) }],
    { signal },
  );
  if (!text) throw new AIError('unknown', 'Risposta vuota');
  const conversationId = await conversationRepository.createConversation(db, {
    title,
    provider: settings.ai.provider,
    model: settings.ai.model,
  });
  const msg = await conversationRepository.addMessage(db, {
    conversationId,
    role: 'assistant',
    content: '',
    status: 'streaming',
  });
  await conversationRepository.finishMessage(db, msg.id, {
    content: text,
    status: 'complete',
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
  });
  return { conversationId, text };
}
