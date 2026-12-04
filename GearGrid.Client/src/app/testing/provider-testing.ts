import { Company, ProviderEquipment, ProviderOrder } from '../core/provider/provider.models';

export function company(overrides: Partial<Company> = {}): Company {
  return {
    companyId: 3,
    companyName: 'Kigali Sound Co',
    registrationNumber: 'RW-2024-118',
    description: 'PA systems, mixers and power for weddings and conferences.',
    businessPhone: '0788654321',
    businessEmail: 'bookings@kigalisound.test',
    city: 'Kigali',
    physicalAddress: 'KN 5 Rd, Kiyovu',
    defaultTermsAndConditions: '1. Return clean.',
    logoUrl: null,
    verificationStatus: 'Approved',
    adminNotes: null,
    verifiedAt: '2026-11-20T08:00:00Z',
    createdAt: '2026-11-18T08:00:00Z',
    ...overrides,
  };
}

export function providerItem(overrides: Partial<ProviderEquipment> = {}): ProviderEquipment {
  return {
    equipmentId: 15,
    categoryId: 1,
    categoryName: 'Audio & Lighting',
    name: 'JBL PRX815 powered speaker',
    serialOrAssetCode: 'KSC-AUD-015',
    description: '15-inch two-way powered PA speaker.',
    dailyRate: 45000,
    securityDeposit: 100000,
    totalQuantity: 4,
    availableQuantity: 3,
    status: 'Available',
    specificTerms: null,
    imageUrl: null,
    ...overrides,
  };
}

export function providerOrder(overrides: Partial<ProviderOrder> = {}): ProviderOrder {
  return {
    orderId: 41,
    orderReference: 'GG-261203-K7P2QD',
    renterUserId: 9,
    renterName: 'Aline Uwase',
    renterEmail: 'aline@geargrid.test',
    equipmentId: 15,
    equipmentName: 'JBL PRX815 powered speaker',
    quantity: 2,
    startDate: '2026-12-19T00:00:00',
    endDate: '2026-12-20T00:00:00',
    totalDays: 2,
    totalAmount: 180000,
    status: 'Pending',
    expiresAt: '2026-12-03T10:25:00Z',
    providerNotes: null,
    createdAt: '2026-12-03T09:55:00Z',
    agreementText: 'RENTAL AGREEMENT',
    ...overrides,
  };
}

/** Reads a multipart body as a plain object (File values become their file names). */
export function formDataEntries(body: unknown): Record<string, string> {
  const entries: Record<string, string> = {};
  (body as FormData).forEach((value, key) => {
    entries[key] = typeof value === 'string' ? value : value.name;
  });
  return entries;
}
