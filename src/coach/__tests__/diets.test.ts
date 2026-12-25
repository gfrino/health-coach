import {
  DIETS,
  getDefaultSettings,
  NUTRITION_APPROACHES,
  type Diet,
} from '@/config/settingsSchema';
import itLocale from '@/i18n/locales/it.json';

import { composeSystemPrompt } from '../context';
import { dietsConflict, toggleDiet } from '../dietCombos';
import { DIET_GUIDES, dietGuideText } from '../diets';

/** Tutti gli insiemi di diete che l'app lascia scegliere (compreso quello vuoto). */
const allowedSets = DIETS.reduce<Diet[][]>(
  (sets, d) => [
    ...sets,
    ...sets.filter((s) => s.every((x) => !dietsConflict(x, d))).map((s) => [...s, d]),
  ],
  [[]],
);

const now = new Date(2026, 8, 29, 20, 0);

describe('schede delle diete', () => {
  it('ogni opzione ha una scheda completa e un’etichetta', () => {
    for (const d of NUTRITION_APPROACHES) {
      const g = DIET_GUIDES[d];
      expect(g.summary.length).toBeGreaterThan(20);
      expect(g.principles.length).toBeGreaterThan(0);
      expect((itLocale.coachSetup.nutritionOptions as Record<string, string>)[d]).toBeTruthy();
    }
  });

  it('Healthy Keto: la scheda completa arriva ai modelli cloud', () => {
    const p = composeSystemPrompt({
      coach: { ...getDefaultSettings().coach, nutritionApproaches: ['healthyKeto'] },
      language: 'it',
      now,
    });
    expect(p).toContain('Healthy Keto® (Dr. Eric Berg)');
    expect(p).toMatch(/7–10 cups/);
    expect(p).toMatch(/intermittent fasting/);
    expect(p).toMatch(/Avoid or limit: .*seed oils/);
  });

  it('senza lectine: versione ridotta sul telefono', () => {
    const t = dietGuideText(['lectinFree'], true);
    expect(t).toMatch(/^Nutrition: Lectin-free/);
    expect(t).not.toContain('Prefer:');
  });

  it('il prompt compatto resta entro il budget del modello sul telefono', () => {
    for (const nutritionApproaches of allowedSets) {
      const p = composeSystemPrompt({
        coach: { ...getDefaultSettings().coach, nutritionApproaches },
        language: 'it',
        now,
        compact: true,
      });
      // ~4 caratteri per token: sotto i ~1200 token lascia spazio a dati e conversazione.
      expect(p.length).toBeLessThan(4800);
    }
  });
});

describe('diete combinate', () => {
  it('senza lectine e Healthy Keto stanno insieme e arrivano entrambe al coach', () => {
    const { diets, replaced } = toggleDiet(['lectinFree'], 'healthyKeto');
    expect(diets).toEqual(['lectinFree', 'healthyKeto']);
    expect(replaced).toEqual([]);
    const full = dietGuideText(diets);
    expect(full).toContain('followed TOGETHER');
    expect(full).toContain(DIET_GUIDES.lectinFree.principles[0]);
    expect(full).toContain(DIET_GUIDES.healthyKeto.principles[0]);
    expect(dietGuideText(diets, true)).toMatch(/lectin-free.*Healthy Keto.*ALL allow/);
  });

  it('una dieta in contrasto prende il posto delle altre incompatibili e tiene il resto', () => {
    expect(toggleDiet(['vegan', 'intermittentFasting'], 'carnivore')).toEqual({
      diets: ['intermittentFasting', 'carnivore'],
      replaced: ['vegan'],
    });
  });

  it('un secondo tocco toglie la dieta, "nessuna preferenza" le toglie tutte', () => {
    expect(toggleDiet(['keto', 'paleo'], 'keto').diets).toEqual(['paleo']);
    expect(toggleDiet(['keto', 'paleo'], 'none').diets).toEqual([]);
  });

  it('digiuno, low-FODMAP e senza lectine si combinano con tutte', () => {
    for (const a of ['intermittentFasting', 'lowFodmap', 'lectinFree'] as const)
      for (const b of DIETS) expect(dietsConflict(a, b)).toBe(false);
  });
});
