import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useRef, useState } from 'react';

import { stopSpeaking } from './speak';

/** Volume del microfono per le onde della modalità vocale (10 volte al secondo). */
const VOLUME_EVENTS = { enabled: true, intervalMillis: 100 };

export type VoiceError = 'permission' | 'unavailable' | 'no-speech' | 'other';

/**
 * Dettatura: trascrizione in tempo reale, testo finale consegnato a `onFinal`.
 * Usa il riconoscimento sul telefono quando disponibile (l'audio non esce dal dispositivo);
 * altrimenti il servizio vocale di sistema (Apple/Google).
 */
export function useVoiceInput(locale: string, onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<VoiceError | null>(null);
  const latest = useRef('');
  const triedOnDevice = useRef(false);
  // Gli eventi del riconoscimento sono globali: ogni istanza reagisce solo a quello che ha avviato.
  const owner = useRef(false);
  /** Volume del microfono 0…1 (solo per l'animazione), aggiornato senza re-render. */
  const volume = useRef(0);

  useSpeechRecognitionEvent('volumechange', (e) => {
    if (!owner.current) return;
    // Da -2 (silenzio) a 10: sotto 0 non si sente nulla.
    volume.current = Math.max(0, Math.min(1, e.value / 8));
  });

  useSpeechRecognitionEvent('start', () => owner.current && setListening(true));
  useSpeechRecognitionEvent('result', (e) => {
    if (!owner.current) return;
    const text = e.results[0]?.transcript ?? '';
    latest.current = text;
    setTranscript(text);
  });
  useSpeechRecognitionEvent('end', () => {
    if (!owner.current) return;
    owner.current = false;
    volume.current = 0;
    setListening(false);
    const text = latest.current.trim();
    latest.current = '';
    setTranscript('');
    if (text) onFinal(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (!owner.current) return;
    setListening(false);
    // Lingua non installata per il riconoscimento offline: si riprova con quello di sistema.
    if (
      triedOnDevice.current &&
      (e.error === 'language-not-supported' || e.error === 'service-not-allowed')
    ) {
      triedOnDevice.current = false;
      ExpoSpeechRecognitionModule.start({
        lang: locale,
        interimResults: true,
        addsPunctuation: true,
        volumeChangeEventOptions: VOLUME_EVENTS,
      });
      return;
    }
    owner.current = false;
    if (e.error === 'aborted') return;
    setError(
      e.error === 'not-allowed' ? 'permission' : e.error === 'no-speech' ? 'no-speech' : 'other',
    );
  });

  const start = useCallback(async () => {
    setError(null);
    stopSpeaking();
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      setError('permission');
      return;
    }
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      setError('unavailable');
      return;
    }
    const onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
    triedOnDevice.current = onDevice;
    owner.current = true;
    ExpoSpeechRecognitionModule.start({
      lang: locale,
      interimResults: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: onDevice,
      volumeChangeEventOptions: VOLUME_EVENTS,
    });
  }, [locale]);

  const stop = useCallback(() => ExpoSpeechRecognitionModule.stop(), []);
  const readVolume = useCallback(() => volume.current, []);

  return {
    listening,
    transcript,
    error,
    readVolume,
    start,
    stop,
    clearError: () => setError(null),
  };
}
