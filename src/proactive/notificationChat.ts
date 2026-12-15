import * as conversationRepository from '@/db/repositories/conversationRepository';
import * as programRepository from '@/db/repositories/programRepository';
import type { Db } from '@/db/types';

/**
 * Toccando una notifica si apre una chat che INIZIA con il messaggio del coach (lo stesso testo
 * della notifica), così l'utente risponde a lui. Prima si apriva una domanda scritta come se
 * l'avesse fatta l'utente, che non era intuitivo.
 */

export interface NotificationMessage {
  /** Id della notifica (es. "recovery:2026-12-15"): toccandola due volte si riapre la stessa chat. */
  id: string;
  title: string;
  body: string;
}

const KEY_PREFIX = 'notif:';

/** Testo del primo messaggio del coach: titolo in grassetto e corpo della notifica. */
export function notificationMessageText(n: Pick<NotificationMessage, 'title' | 'body'>): string {
  const title = n.title.trim();
  const body = n.body.trim();
  return title ? `**${title}**\n\n${body}` : body;
}

/** Chat della notifica (creata la prima volta, poi riaperta). */
export async function conversationForNotification(
  db: Db,
  n: NotificationMessage,
  ai: { provider: string | null; model: string | null },
): Promise<string> {
  const key = `${KEY_PREFIX}${n.id}`;
  const existing = await programRepository.getCheckin(db, key);
  if (
    existing?.conversationId &&
    (await conversationRepository.getConversation(db, existing.conversationId))
  )
    return existing.conversationId;
  const conversationId = await conversationRepository.createConversation(db, {
    title: n.title || null,
    provider: ai.provider,
    model: ai.model,
  });
  await conversationRepository.addMessage(db, {
    conversationId,
    role: 'assistant',
    content: notificationMessageText(n),
    status: 'complete',
  });
  // Riassunto vuoto: non conta tra i check-in recenti né tra le notifiche scartate.
  await programRepository.saveCheckin(db, key, conversationId, null);
  return conversationId;
}
