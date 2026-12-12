import { createRouter, createWebHistory } from 'vue-router';
import { useSession } from './stores/session';

const routes = [
  { path: '/', redirect: '/subscriptions' },
  { path: '/login', name: 'login', component: () => import('./views/Login.vue'), meta: { public: true, bare: true } },
  { path: '/subscriptions', name: 'subscriptions', component: () => import('./views/Subscriptions.vue') },
  { path: '/schedule', name: 'schedule', component: () => import('./views/Schedule.vue') },
  { path: '/holidays', name: 'holidays', component: () => import('./views/Holidays.vue') },
  { path: '/print/:date', name: 'print', component: () => import('./views/PrintDay.vue'), meta: { bare: true } },
  { path: '/orders', name: 'orders', component: () => import('./views/Orders.vue') },
  { path: '/print-orders/:date', name: 'print-orders', component: () => import('./views/PrintOrders.vue'), meta: { bare: true } },
  { path: '/products', name: 'products', component: () => import('./views/Products.vue') },
  { path: '/products/:id', name: 'product', component: () => import('./views/ProductEdit.vue') },
  { path: '/settings/checkout', name: 'checkout-settings', component: () => import('./views/CheckoutSettings.vue') },
  { path: '/messages', name: 'messages', component: () => import('./views/Messages.vue') },
  { path: '/import', name: 'import', component: () => import('./views/Import.vue') },
  { path: '/settings', name: 'settings', component: () => import('./views/Settings.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/subscriptions' },
];

export const router = createRouter({ history: createWebHistory(), routes });

router.beforeEach(async (to) => {
  const session = useSession();
  if (!session.loaded) {
    try {
      await session.refresh();
    } catch {
      // Server unreachable: let the login view show the error.
    }
  }
  if (to.meta.public) {
    if (to.name === 'login' && session.user) return { path: to.query.next || '/subscriptions' };
    return true;
  }
  if (!session.user) return { name: 'login', query: to.fullPath !== '/subscriptions' ? { next: to.fullPath } : {} };
  return true;
});
