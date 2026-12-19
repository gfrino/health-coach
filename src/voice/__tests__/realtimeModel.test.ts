import { OpenAIRealtimeSession, pickRealtimeModel } from '../realtime/openaiRealtime';

jest.mock('react-native-webrtc', () => ({}));
jest.mock('audio-route', () => null);

describe('pickRealtimeModel', () => {
  it('sceglie il modello realtime più recente, non mini né datato', () => {
    expect(
      pickRealtimeModel([
        'gpt-realtime',
        'gpt-realtime-mini',
        'gpt-realtime-2',
        'gpt-realtime-2.1',
        'gpt-realtime-2.1-mini',
        'gpt-realtime-2025-08-28',
        'gpt-6.1',
      ]),
    ).toBe('gpt-realtime-2.1');
  });

  it('ripiega su gpt-realtime', () => {
    expect(pickRealtimeModel(['gpt-5.5'])).toBe('gpt-realtime');
  });
});

describe('volumi per le onde', () => {
  it('una sola lettura delle statistiche alla volta, mai dopo la fine', async () => {
    const s = new OpenAIRealtimeSession(
      {
        apiKey: 'k',
        instructions: '',
        tools: [],
        language: 'it',
        history: [],
        executeTool: async () => ({ content: '' }),
      },
      {} as never,
    );
    let release: (v: Map<string, Record<string, unknown>>) => void = () => {};
    const getStats = jest.fn(
      () => new Promise<Map<string, Record<string, unknown>>>((r) => (release = r)),
    );
    (s as unknown as { pc: unknown }).pc = { getStats };
    const first = s.levels();
    // Mentre la prima è in corso, le altre non chiamano getStats.
    expect(await s.levels()).toBeNull();
    expect(await s.levels()).toBeNull();
    expect(getStats).toHaveBeenCalledTimes(1);
    release(new Map([['a', { type: 'inbound-rtp', kind: 'audio', audioLevel: 0.25 }]]));
    expect((await first)?.coach).toBeCloseTo(0.8);
    // Fallisce → null, e la lettura successiva riparte.
    getStats.mockImplementationOnce(() => Promise.reject(new Error('x')));
    expect(await s.levels()).toBeNull();
    expect(getStats).toHaveBeenCalledTimes(2);
  });
});
