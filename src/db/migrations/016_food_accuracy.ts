import type { Migration } from './types';

/**
 * Diario trasparente:
 * - `food_entries.accuracy`: 'weighed' (quantità pesata) o 'estimated' (foto, descrizione,
 *   porzione a occhio). NULL = voce precedente a questa migrazione: si legge come stimata.
 * - `food_days`: per giorno, se l'utente ha segnato la giornata come completa (ha registrato
 *   tutto) e quali pasti ha saltato davvero (JSON, es. ["dinner"]).
 */
export const migration016: Migration = {
  version: 16,
  name: 'food_accuracy',
  up: `ALTER TABLE food_entries ADD COLUMN accuracy TEXT;
CREATE TABLE food_days (
  day TEXT PRIMARY KEY NOT NULL,
  complete INTEGER NOT NULL DEFAULT 0,
  skipped TEXT,
  updated_at INTEGER NOT NULL
);`,
};
