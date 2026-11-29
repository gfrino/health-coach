import type { Db } from '../types';

export interface SentNotification {
  id: string;
  kind: string;
  sentAt: number;
  /** Argomento scelto dall'AI (sleep, nutrition, …); null per le notifiche a testo fisso. */
  topic?: string | null;
  /** Testo mostrato, per non ripeterlo nelle notifiche successive. */
  body?: string | null;
}

export async function recentNotifications(db: Db, sinceMs: number): Promise<SentNotification[]> {
  const rows = await db.getAllAsync<{
    id: string;
    kind: string;
    sent_at: number;
    topic: string | null;
    body: string | null;
  }>(
    'SELECT id, kind, sent_at, topic, body FROM notification_log WHERE sent_at >= ? ORDER BY sent_at DESC',
    [sinceMs],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    sentAt: r.sent_at,
    topic: r.topic,
    body: r.body,
  }));
}

export async function logNotification(db: Db, n: SentNotification): Promise<void> {
  await db.runAsync(
    'INSERT OR IGNORE INTO notification_log (id, kind, sent_at, topic, body) VALUES (?, ?, ?, ?, ?)',
    [n.id, n.kind, n.sentAt, n.topic ?? null, n.body ?? null],
  );
}
