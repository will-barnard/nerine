<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSession } from './stores/session';

const route = useRoute();
const router = useRouter();
const session = useSession();
const bare = computed(() => route.meta.bare);

// Orders, products and the storefront design suite are later phases; they're
// listed so staff can see what's coming, but aren't links yet.
const nav = [
  { to: '/subscriptions', label: 'Subscriptions' },
  { to: '/schedule', label: 'Schedule' },
  { to: '/holidays', label: 'Holiday planner' },
];
const later = ['Orders', 'Products', 'Storefront'];

async function logout() {
  await session.logout();
  router.push('/login');
}
</script>

<template>
  <RouterView v-if="bare" />
  <div v-else class="shell">
    <aside class="side no-print">
      <div class="brand">
        <span class="wordmark">nerine</span>
        <span class="sub">mission control</span>
      </div>
      <nav>
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" class="nav-link">{{ n.label }}</RouterLink>
        <div class="nav-later">
          <span v-for="l in later" :key="l" class="nav-link disabled" title="Coming in a later phase">{{ l }}</span>
        </div>
      </nav>
      <div class="side-foot">
        <RouterLink to="/import" class="nav-link">Import orders</RouterLink>
        <RouterLink to="/settings" class="nav-link">Settings</RouterLink>
        <div class="me">
          <span>{{ session.user?.name || session.user?.email }}</span>
          <button class="ghost sm" @click="logout">Sign out</button>
        </div>
      </div>
    </aside>
    <main class="main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.shell { display: grid; grid-template-columns: 220px 1fr; min-height: 100vh; }
.side {
  position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 22px;
  padding: 24px 14px 18px; border-right: 1px solid var(--line); background: #f2eee7;
}
.brand { padding: 0 10px; display: grid; }
.wordmark { font: 600 34px/1 var(--serif); color: var(--sage); letter-spacing: 0.01em; }
.brand .sub { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--ink-3); margin-top: 4px; }
nav { display: grid; gap: 2px; }
.nav-link {
  display: block; padding: 8px 10px; border-radius: 8px; color: var(--ink-2); text-decoration: none; font-weight: 500;
}
.nav-link:hover { background: rgba(56, 74, 59, 0.07); color: var(--ink); }
.nav-link.router-link-active { background: var(--card); color: var(--sage); box-shadow: var(--shadow); }
.nav-later { margin-top: 14px; padding-top: 12px; border-top: 1px dashed var(--line-2); display: grid; gap: 2px; }
.nav-link.disabled { color: var(--ink-3); cursor: default; font-weight: 400; }
.nav-link.disabled:hover { background: none; }
.nav-link.disabled::after { content: 'soon'; float: right; font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.7; padding-top: 2px; }
.side-foot { margin-top: auto; display: grid; gap: 2px; }
.me { display: flex; align-items: center; justify-content: space-between; padding: 10px 10px 0; margin-top: 8px; border-top: 1px solid var(--line); font-size: 12px; color: var(--ink-2); gap: 6px; }
.me span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.main { min-width: 0; }
@media (max-width: 860px) {
  .shell { grid-template-columns: 1fr; }
  .side { position: static; height: auto; flex-direction: row; flex-wrap: wrap; align-items: center; padding: 12px; }
  nav { grid-auto-flow: column; }
  .nav-later, .side-foot .me { display: none; }
  .side-foot { margin: 0; grid-auto-flow: column; }
}
</style>
