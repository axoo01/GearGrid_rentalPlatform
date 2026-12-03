import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    title: 'GearGrid · Rent event equipment',
    loadComponent: () => import('./pages/home/home').then((m) => m.Home),
  },
  // Feature routes (browse, auth, renter, provider, admin) are added in their own branches.
  { path: '**', redirectTo: '' },
];
