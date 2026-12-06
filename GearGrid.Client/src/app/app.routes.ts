import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/auth/auth.guards';
import { authMatcher, authTitle } from './pages/auth/auth-routing';

export const routes: Routes = [
  {
    path: '',
    title: 'GearGrid · Rent event equipment',
    loadComponent: () => import('./pages/home/home').then((m) => m.Home),
  },
  {
    // /login and /register: the auth modal over the home page (one route, so switching tabs keeps the page).
    matcher: authMatcher,
    title: authTitle,
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/auth-page').then((m) => m.AuthPage),
  },

  {
    path: 'browse',
    title: 'Browse equipment · GearGrid',
    loadComponent: () => import('./pages/browse/browse').then((m) => m.Browse),
  },
  {
    path: 'equipment/:id',
    title: 'Equipment details · GearGrid',
    loadComponent: () => import('./pages/equipment-detail/equipment-detail').then((m) => m.EquipmentDetailPage),
  },
  {
    // Receives ?start=yyyy-MM-dd&end=yyyy-MM-dd&qty=n from the details page.
    path: 'bookings/new/:id',
    title: 'Book equipment · GearGrid',
    canActivate: [roleGuard('Renter')],
    loadComponent: () => import('./pages/booking-flow/booking-flow').then((m) => m.BookingFlow),
  },
  {
    path: 'bookings/:id',
    title: 'Booking details · GearGrid',
    canActivate: [roleGuard('Renter')],
    loadComponent: () => import('./pages/booking-detail/booking-detail').then((m) => m.BookingDetail),
  },
  {
    path: 'rentals',
    title: 'My rentals · GearGrid',
    canActivate: [roleGuard('Renter')],
    loadComponent: () => import('./pages/rentals/rentals').then((m) => m.Rentals),
  },
  {
    path: 'provider',
    canActivate: [roleGuard('Provider')],
    children: [
      {
        path: '',
        title: 'Provider dashboard · GearGrid',
        loadComponent: () => import('./pages/provider/overview/provider-overview').then((m) => m.ProviderOverview),
      },
      {
        path: 'equipment',
        title: 'My equipment · GearGrid',
        loadComponent: () => import('./pages/provider/equipment/provider-equipment').then((m) => m.ProviderEquipmentList),
      },
      {
        path: 'equipment/new',
        title: 'Add equipment · GearGrid',
        loadComponent: () => import('./pages/provider/equipment-form/equipment-form').then((m) => m.EquipmentForm),
      },
      {
        path: 'equipment/:id/edit',
        title: 'Edit equipment · GearGrid',
        loadComponent: () => import('./pages/provider/equipment-form/equipment-form').then((m) => m.EquipmentForm),
      },
      {
        path: 'orders',
        title: 'Orders · GearGrid',
        loadComponent: () => import('./pages/provider/orders/provider-orders').then((m) => m.ProviderOrders),
      },
    ],
  },
  {
    path: 'admin',
    canActivate: [roleGuard('Admin')],
    loadComponent: () => import('./pages/admin/admin-shell').then((m) => m.AdminShell),
    children: [
      {
        path: '',
        title: 'Admin overview · GearGrid',
        loadComponent: () => import('./pages/admin/overview/admin-overview').then((m) => m.AdminOverview),
      },
      {
        // ?status=approved|rejected|all (default pending) &page=n
        path: 'companies',
        title: 'Companies · Admin · GearGrid',
        loadComponent: () => import('./pages/admin/companies/admin-companies').then((m) => m.AdminCompanies),
      },
      {
        path: 'categories',
        title: 'Categories · Admin · GearGrid',
        loadComponent: () => import('./pages/admin/categories/admin-categories').then((m) => m.AdminCategories),
      },
      {
        // ?q=search&role=renter|provider|admin&page=n
        path: 'users',
        title: 'Users · Admin · GearGrid',
        loadComponent: () => import('./pages/admin/users/admin-users').then((m) => m.AdminUsers),
      },
      {
        // ?status=pending|approved|active|completed|rejected|cancelled|expired&page=n
        path: 'orders',
        title: 'Orders · Admin · GearGrid',
        loadComponent: () => import('./pages/admin/orders/admin-orders').then((m) => m.AdminOrders),
      },
    ],
  },

  {
    path: 'account/security',
    title: 'Security · GearGrid',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/account/security/account-security').then((m) => m.AccountSecurity),
  },

  { path: '**', redirectTo: '' },
];
