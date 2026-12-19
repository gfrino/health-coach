import { createTestDb } from '@/test/nodeSqliteDb';

import { migrate } from '../migrate';
import { migration014 } from '../migrations/014_workout_types';

describe('migrazione 014: tipi di allenamento', () => {
  it('ricava il tipo dei vecchi allenamenti "other" dal codice nei metadati', async () => {
    const db = createTestDb();
    await migrate(db);
    const add = (id: string, type: string, source: string, metadata: unknown) =>
      db.runAsync(
        `INSERT INTO workouts (id, activity_type, start_at, end_at, duration_s, source, source_id, metadata)
         VALUES (?, ?, 0, 1, 1, ?, ?, ?)`,
        [id, type, source, id, JSON.stringify(metadata)],
      );
    await add('a', 'other', 'apple_health', { hkActivityType: 48 });
    await add('b', 'other', 'apple_health', { hkActivityType: 3000 });
    await add('c', 'other', 'health_connect', { hcExerciseType: 76 });
    await add('d', 'running', 'apple_health', { hkActivityType: 48 });
    await db.execAsync(migration014.up);
    const rows = await db.getAllAsync<{ id: string; activity_type: string }>(
      'SELECT id, activity_type FROM workouts ORDER BY id',
      [],
    );
    expect(rows.map((r) => r.activity_type)).toEqual(['tennis', 'other', 'tennis', 'running']);
  });
});
