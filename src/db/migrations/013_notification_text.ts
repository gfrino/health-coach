import type { Migration } from './types';

/**
 * Notifiche scritte dall'AI: si conservano argomento e testo, così le successive non ripetono
 * lo stesso tema (prima erano sempre testi fissi, spesso sui passi).
 */
export const migration013: Migration = {
  version: 13,
  name: 'notification_text',
  up: `ALTER TABLE notification_log ADD COLUMN topic TEXT;
ALTER TABLE notification_log ADD COLUMN body TEXT;`,
};
