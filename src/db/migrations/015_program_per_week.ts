import type { Migration } from './types';

/**
 * Azioni "N volte a settimana" senza giorni fissi (es. tennis 3 volte a settimana).
 * NULL = non salvato: si ricava dal testo dell'azione (o del programma, se ha una sola azione).
 * 0 = salvato come azione quotidiana normale.
 */
export const migration015: Migration = {
  version: 15,
  name: 'program_per_week',
  up: `ALTER TABLE program_items ADD COLUMN per_week INTEGER;`,
};
