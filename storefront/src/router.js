import { createRouter, createWebHistory } from 'vue-router';

// URLs match the Squarespace site exactly (including its auto-generated
// product slugs), so links, bookmarks and search results keep working at
// cutover without a redirect map.
const routes = [
  { path: '/shop/p/:slug', name: 'product', component: () => import('./views/ProductView.vue') },
  { path: '/shop/:category?', name: 'shop', component: () => import('./views/ShopView.vue') },
  { path: '/cart', name: 'cart', component: () => import('./views/CartView.vue') },
  { path: '/checkout', name: 'checkout', component: () => import('./views/CheckoutView.vue') },
  { path: '/checkout/success', name: 'checkout-success', component: () => import('./views/CheckoutSuccess.vue') },
  { path: '/:path(.*)*', name: 'page', component: () => import('./views/PageView.vue') },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: (to, from, saved) => saved || { top: 0 },
});
