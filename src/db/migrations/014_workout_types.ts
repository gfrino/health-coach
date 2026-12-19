import { HC_EXERCISE } from '@/sources/normalize/healthConnect';
import { HK_ACTIVITY } from '@/sources/normalize/healthKit';

import type { Migration } from './types';

const remap = (source: string, key: string, map: Record<number, string>) => {
  const cases = Object.entries(map)
    .map(([code, name]) => `WHEN ${Number(code)} THEN '${name}'`)
    .join(' ');
  return `UPDATE workouts SET activity_type = CASE json_extract(metadata, '$.${key}') ${cases} ELSE activity_type END
WHERE activity_type = 'other' AND source = '${source}' AND metadata IS NOT NULL;`;
};

/**
 * Allenamenti già salvati come "other" (es. il tennis): si ricava il tipo vero dal codice
 * originale conservato nei metadati. Idempotente: tocca solo le righe ancora "other".
 */
export const migration014: Migration = {
  version: 14,
  name: 'workout_types',
  up: [
    remap('apple_health', 'hkActivityType', HK_ACTIVITY),
    remap('health_connect', 'hcExerciseType', HC_EXERCISE),
  ].join('\n'),
};
