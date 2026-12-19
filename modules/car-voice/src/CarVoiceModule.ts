import { NativeModule, requireOptionalNativeModule } from 'expo';

/** Stati del template vocale di CarPlay (massimo 5, imposto da Apple). */
export type CarVoiceState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

/**
 * Tocchi sullo schermo dell'auto. `topic:<id>` = una domanda pronta della schermata iniziale
 * (solo dalle build con la schermata iniziale nuova).
 */
export type CarAction = 'start' | 'tap' | 'mute' | 'end' | `topic:${string}`;

/** Domanda pronta nella schermata iniziale di CarPlay. */
export interface CarTopic {
  id: string;
  /** Testo della riga, es. "Com'è andata oggi?". */
  title: string;
  /** Simbolo SF della riga (es. "sun.max.fill"). */
  symbol: string;
}

/** Testi già tradotti, mandati da JS (il nativo non conosce la lingua scelta nell'app). */
export interface CarVoiceTexts {
  appTitle: string;
  talk: string;
  /** Sotto "Parla con…": cosa succede toccando. Ignorato dalle build precedenti. */
  talkDetail?: string;
  /** Titolo della sezione delle domande pronte. */
  topicsTitle?: string;
  topics?: CarTopic[];
  states: Record<CarVoiceState, string>;
  ok: string;
}

type Events = {
  onAction: (e: { action: CarAction }) => void;
  onConnection: (e: { connected: boolean }) => void;
  /** AlbA entra o esce dal primo piano sullo schermo dell'auto (l'auto resta collegata). */
  onVisibility: (e: { visible: boolean }) => void;
};

declare class CarVoiceModule extends NativeModule<Events> {
  isConnected(): boolean;
  /** AlbA in primo piano su CarPlay. Assente nelle build precedenti alla 1.44.2. */
  isVisible?(): boolean;
  setTexts(texts: CarVoiceTexts): Promise<void>;
  /** Mostra il template vocale (se non è già visibile) e attiva lo stato. */
  setState(state: CarVoiceState, muted: boolean): Promise<void>;
  /** Avviso sullo schermo dell'auto (es. AI non configurata). */
  showMessage(message: string): Promise<void>;
  /** Chiude il template vocale e torna alla schermata iniziale. */
  close(): Promise<void>;
}

/** `null` su Android, nei test e nelle build senza CarPlay. */
export default requireOptionalNativeModule<CarVoiceModule>('CarVoice');
