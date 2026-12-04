import { Routes } from '@angular/router';
import { guestGuard, roleGuard } from './core/auth/auth.guards';

const placeholder = () => import('./pages/placeholder/placeholder').then((m) => m.Placeholder);

export const routes: Routes = [
  {
    path: '',
    title: 'GearGrid · Rent event equipment',
    loadComponent: () => import('./pages/home/home').then((m) => m.Home),
  },
  {
    path: 'login',
    title: 'Log in · GearGrid',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'register',
    title: 'Create account · GearGrid',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/register/register').then((m) => m.Register),
  },

  // Placeholders until each feature checkpoint replaces them; the guards are already final.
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
    title: 'Admin · GearGrid',
    canActivate: [roleGuard('Admin')],
    loadComponent: placeholder,
    data: { eyebrow: 'Admin', heading: 'Platform admin', note: 'Stats, categories, users, companies and orders.' },
  },

  { path: '**', redirectTo: '' },
];
