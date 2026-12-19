import { NativeModule, requireOptionalNativeModule } from 'expo';

/** Foto incollata, già salvata in un file temporaneo dell'app. */
export interface PastedImage {
  uri: string;
  mimeType: string;
}

type ImagePasteEvents = {
  onPasteImage: (event: { files: PastedImage[] }) => void;
};

declare class ImagePasteModule extends NativeModule<ImagePasteEvents> {
  /**
   * Attiva "Incolla" per le foto nel menu di sistema (tieni premuto sul campo) del campo di testo
   * che ha il cursore. Da chiamare al focus del campo e da spegnere al blur.
   */
  setEnabled(on: boolean): void;
}

/** `null` nei test e nelle build che non contengono il modulo. */
export default requireOptionalNativeModule<ImagePasteModule>('ImagePaste');
