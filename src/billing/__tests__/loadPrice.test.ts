const mockFetchProducts = jest.fn();

jest.mock(
  'expo-iap',
  () => ({
    initConnection: jest.fn(async () => true),
    purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
    purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
    fetchProducts: (...a: unknown[]) => mockFetchProducts(...a),
    ErrorCode: { UserCancelled: 'user-cancelled' },
  }),
  { virtual: true },
);
jest.mock('../accessStore', () => ({ loadAccess: jest.fn(), savePurchased: jest.fn() }));

import { FULL_PRODUCT_ID } from '../access';
import { useBillingStore } from '../billingStore';

// Lo sblocco aperto da Opzioni/menu (anche per utenti storici) carica il prezzo se manca.
describe('loadPrice', () => {
  beforeEach(() => {
    mockFetchProducts.mockReset();
    useBillingStore.setState({ status: 'grandfathered', price: null });
  });

  it('carica il prezzo dallo store quando manca', async () => {
    mockFetchProducts.mockResolvedValue([{ id: FULL_PRODUCT_ID, displayPrice: 'CHF 5.00' }]);
    await useBillingStore.getState().loadPrice();
    expect(useBillingStore.getState().price).toBe('CHF 5.00');
  });

  it('non contatta lo store se il prezzo c’è già o se è già acquistato', async () => {
    useBillingStore.setState({ price: 'CHF 5.00' });
    await useBillingStore.getState().loadPrice();
    useBillingStore.setState({ price: null, status: 'purchased' });
    await useBillingStore.getState().loadPrice();
    expect(mockFetchProducts).not.toHaveBeenCalled();
  });

  it('store non raggiungibile: nessun errore, prezzo vuoto', async () => {
    mockFetchProducts.mockRejectedValue(new Error('offline'));
    await expect(useBillingStore.getState().loadPrice()).resolves.toBeUndefined();
    expect(useBillingStore.getState().price).toBeNull();
  });
});
