import { chatThinkingLevel } from '../providers/gemini';

describe('chatThinkingLevel', () => {
  it('usa low per Flash 3.x e per le risposte veloci', () => {
    expect(chatThinkingLevel('gemini-3-flash')).toBe('low');
    expect(chatThinkingLevel('models/gemini-3.5-flash')).toBe('low');
    expect(chatThinkingLevel('gemini-3-pro', true)).toBe('low');
  });
  it('lascia il default a Pro e ai modelli 2.x', () => {
    expect(chatThinkingLevel('gemini-3-pro')).toBeNull();
    expect(chatThinkingLevel('gemini-2.5-flash')).toBeNull();
  });
});
