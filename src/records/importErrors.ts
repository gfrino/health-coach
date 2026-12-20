import type { TFunction } from 'i18next';

/** Messaggio per l'utente quando un import di referti non riesce. */
export function importErrorMessage(t: TFunction, e: unknown): string {
  const code = e instanceof Error ? e.message : String(e ?? '');
  switch (code) {
    case 'file_too_large':
      return t('records.tooLarge');
    case 'unsupported_type':
      return t('records.unsupported');
    case 'permission_denied':
      return t('records.cameraDenied');
    case 'paste_denied':
      return t('records.pasteDenied');
    default:
      // Errore inatteso (lettura del file, database…): il dettaglio aiuta a capire cosa è successo.
      return code ? `${t('errors.generic')}\n\n(${code})` : t('errors.generic');
  }
}
