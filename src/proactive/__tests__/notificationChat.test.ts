import { migrate } from '@/db/migrate';
import * as conversationRepository from '@/db/repositories/conversationRepository';
import { createTestDb } from '@/test/nodeSqliteDb';

import { conversationForNotification, notificationMessageText } from '../notificationChat';

let mockSeq = 0;
jest.mock('@/db/ids', () => ({ newId: () => `id-${++mockSeq}` }));

const ai = { provider: 'openai', model: 'gpt-x' };
const n = {
  id: 'recovery:2026-12-15',
  title: 'Allenamento leggero oggi',
  body: 'La tua HRV è sotto la media: oggi meglio una camminata. Come ti senti?',
};

describe('chat aperta da una notifica', () => {
  it('inizia con il messaggio del coach, non con una domanda dell’utente', async () => {
    const db = createTestDb();
    await migrate(db);
    const id = await conversationForNotification(db, n, ai);
    const messages = await conversationRepository.listMessages(db, id);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ role: 'assistant', status: 'complete' });
    expect(messages[0]?.content).toBe(notificationMessageText(n));
    expect(messages[0]?.content).toContain('Come ti senti?');
    db.close();
  });

  it('toccandola di nuovo riapre la stessa chat', async () => {
    const db = createTestDb();
    await migrate(db);
    const first = await conversationForNotification(db, n, ai);
    expect(await conversationForNotification(db, n, ai)).toBe(first);
    // Chat cancellata nel frattempo: se ne crea una nuova.
    await conversationRepository.deleteConversation(db, first);
    expect(await conversationForNotification(db, n, ai)).not.toBe(first);
    db.close();
  });
});
