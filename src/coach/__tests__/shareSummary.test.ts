import { getDefaultSettings } from '@/config/settingsSchema';

import { composeShareSummary } from '../context';
import { SAFETY_RULES } from '../prompts';

const now = new Date(2026, 11, 15, 17, 0);
const coach = { ...getDefaultSettings().coach, name: 'Francesca' };

describe('riepilogo da condividere', () => {
  it('contiene i dati, non le istruzioni né la memoria del coach', () => {
    const text = composeShareSummary(
      {
        coach,
        language: 'it',
        now,
        profile: {
          sex: 'male',
          birthDate: '1975-03-01',
          heightCm: 180,
          weightKg: 80,
          goals: ['Dormire meglio'],
        },
        memoryFacts: [{ id: 'm1', text: 'Segreto del coach' }],
        summaries: [{ date: '2026-12-14', text: 'Conversazione privata' }],
      },
      'Il mio riepilogo di salute da AlbA.',
    );
    expect(text.startsWith('Il mio riepilogo di salute da AlbA.')).toBe(true);
    expect(text).toContain('DATE: 2026-12-15');
    expect(text).toContain('USER PROFILE');
    expect(text).not.toContain('Francesca');
    expect(text).not.toContain(SAFETY_RULES);
    expect(text).not.toContain('Segreto del coach');
    expect(text).not.toContain('Conversazione privata');
  });
});
