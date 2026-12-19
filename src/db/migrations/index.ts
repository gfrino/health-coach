import { migration001 } from './001_initial';
import { migration002 } from './002_journal_source';
import { migration003 } from './003_message_attachments';
import { migration004 } from './004_notification_log';
import { migration005 } from './005_programs';
import { migration006 } from './006_recipes';
import { migration007 } from './007_food_log';
import { migration008 } from './008_food_details';
import { migration009 } from './009_program_schedule';
import { migration010 } from './010_weight_goal';
import { migration011 } from './011_food_extras';
import { migration012 } from './012_profile_photo';
import { migration013 } from './013_notification_text';
import { migration014 } from './014_workout_types';
import { migration015 } from './015_program_per_week';
import { migration016 } from './016_food_accuracy';
import type { Migration } from './types';

/**
 * Elenco ordinato delle migrazioni. Regole:
 * - non modificare mai una migrazione già rilasciata: aggiungine una nuova;
 * - versioni contigue a partire da 1 (verificato nei test).
 */
export const migrations: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
];

export type { Migration } from './types';
