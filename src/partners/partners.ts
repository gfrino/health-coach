import type { ComponentType } from 'react';

import { Im8Logo } from './Im8Logo';

/** Partner della salute mostrati nel menu laterale. Il primo della lista appare in cima. */
export interface HealthPartner {
  id: string;
  name: string;
  /** Link di acquisto (con il codice partner di AlbA). */
  url: string;
  Logo: ComponentType<{ width?: number }>;
}

export const HEALTH_PARTNERS: HealthPartner[] = [
  { id: 'im8', name: 'IM8', url: 'https://im8health.com/?snowball=Gio10', Logo: Im8Logo },
];
