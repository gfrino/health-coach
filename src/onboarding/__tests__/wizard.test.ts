import { nextStage } from '../wizard';

describe('domande AI dell\'onboarding', () => {
  it('con credito API va ai servizi online', () => {
    expect(nextStage('askApi', true)).toBe('cloud');
  });
  it('senza credito chiede dell\'account Google', () => {
    expect(nextStage('askApi', false)).toBe('askGoogle');
  });
  it('con account Google va a Gemini, senza si configura più tardi', () => {
    expect(nextStage('askGoogle', true)).toBe('cloud');
    expect(nextStage('askGoogle', false)).toBe('later');
  });
  it('gli altri passi non cambiano', () => {
    expect(nextStage('device', true)).toBe('device');
    expect(nextStage('later', false)).toBe('later');
  });
});
