import { AdminCategory, AdminCompany, AdminOrder, AdminStats, AdminUser } from '../core/admin/admin.models';

export function adminStats(overrides: Partial<AdminStats> = {}): AdminStats {
  return { userCount: 42, companyCount: 6, equipmentCount: 118, orderCount: 305, ...overrides };
}

export function adminCategory(overrides: Partial<AdminCategory> = {}): AdminCategory {
  return {
    categoryId: 1,
    categoryName: 'Audio & Lighting',
    description: 'Speakers, mixers and stage lights.',
    equipmentCount: 12,
    ...overrides,
  };
}

export function adminUser(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    userId: 9,
    fullName: 'Aline Uwase',
    email: 'aline@geargrid.test',
    phoneNumber: '0788123456',
    nationalIdOrPassport: null,
    role: 'Renter',
    createdAt: '2026-11-02T08:00:00Z',
    twoFactorEnabled: false,
    ...overrides,
  };
}

export function adminCompany(overrides: Partial<AdminCompany> = {}): AdminCompany {
  return {
    companyId: 3,
    ownerUserId: 5,
    ownerName: 'Eric Mugisha',
    ownerEmail: 'eric@kigalisound.test',
    companyName: 'Kigali Sound Co',
    registrationNumber: 'RW-2024-118',
    description: 'PA systems, mixers and power for weddings and conferences.',
    businessPhone: '0788654321',
    businessEmail: 'bookings@kigalisound.test',
    city: 'Kigali',
    physicalAddress: 'KN 5 Rd, Kiyovu',
    logoUrl: null,
    verificationStatus: 'Pending',
    adminNotes: null,
    verifiedAt: null,
    verifiedByAdminId: null,
    createdAt: '2026-12-01T08:00:00Z',
    ...overrides,
  };
}

export function adminOrder(overrides: Partial<AdminOrder> = {}): AdminOrder {
  return {
    orderId: 41,
    orderReference: 'GG-261203-K7P2QD',
    renterUserId: 9,
    renterName: 'Aline Uwase',
    renterEmail: 'aline@geargrid.test',
    companyId: 3,
    companyName: 'Kigali Sound Co',
    equipmentId: 15,
    equipmentName: 'JBL PRX815 powered speaker',
    quantity: 2,
    startDate: '2026-12-19T00:00:00',
    endDate: '2026-12-20T00:00:00',
    totalDays: 2,
    totalAmount: 180000,
    status: 'Active',
    expiresAt: null,
    providerNotes: null,
    createdAt: '2026-12-03T09:55:00Z',
    agreementText: 'RENTAL AGREEMENT',
    ...overrides,
  };
}
