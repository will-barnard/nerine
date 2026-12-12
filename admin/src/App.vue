<script setup>
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSession } from './stores/session';
import Wordmark from './components/Wordmark.vue';

const route = useRoute();
const router = useRouter();
const session = useSession();
const bare = computed(() => route.meta.bare);

// Site content editing and the designer suite are later phases. They're
// listed so staff can see what's coming, but they aren't links yet.
const nav = [
  { to: '/orders', label: 'orders' },
  { to: '/products', label: 'products' },
  { to: '/subscriptions', label: 'subscriptions' },
  { to: '/schedule', label: 'schedule' },
  { to: '/holidays', label: 'holiday planner' },
  { to: '/messages', label: 'messages' },
];
const later = ['site content', 'design suite'];

async function logout() {
  await session.logout();
  router.push('/login');
}
</script>

<template>
  <RouterView v-if="bare" />
  <div v-else class="shell">
    <aside class="side no-print">
      <RouterLink to="/subscriptions" class="brand">
        <Wordmark />
        <span class="sub">petal hq</span>
      </RouterLink>
      <nav>
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" class="nav-link">{{ n.label }}</RouterLink>
        <div class="nav-later">
          <span v-for="l in later" :key="l" class="nav-link disabled" title="coming in a later phase">{{ l }} <em>soon</em></span>
        </div>
      </nav>
      <div class="side-foot">
        <RouterLink to="/import" class="nav-link">import orders</RouterLink>
        <RouterLink to="/settings" class="nav-link">settings</RouterLink>
        <div class="me">
          <span class="keep">{{ session.user?.name || session.user?.email }}</span>
          <button class="ghost sm" @click="logout">sign out</button>
        </div>
      </div>
    </aside>
    <main class="main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.shell { display: grid; grid-template-columns: 210px 1fr; min-height: 100vh; }
.side {
  position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: 34px;
  padding: 26px 22px 20px; border-right: 1px solid var(--line);
}
.brand { display: grid; gap: 6px; text-decoration: none; justify-items: start; }
.brand .sub { font-size: 12px; color: var(--ink-3); }
nav { display: grid; gap: 4px; }
/* The storefront marks the current page with a ● before the link. */
.nav-link { display: block; padding: 2px 0 2px 14px; color: var(--ink-2); text-decoration: none; position: relative; }
.nav-link:hover { color: var(--ink); }
.nav-link.router-link-active { color: var(--ink); }
.nav-link.router-link-active::before { content: '●'; position: absolute; left: 0; top: 2px; font-size: 9px; line-height: 18px; }
.nav-later { margin-top: 18px; display: grid; gap: 4px; }
.nav-link.disabled { color: var(--ink-3); cursor: default; }
.nav-link.disabled em { font-style: normal; font-size: 11px; opacity: 0.7; margin-left: 4px; }
.side-foot { margin-top: auto; display: grid; gap: 4px; }
.me { display: flex; align-items: center; justify-content: space-between; padding-top: 12px; margin-top: 10px; border-top: 1px solid var(--line); font-size: 12px; color: var(--ink-2); gap: 6px; }
.me span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.me button { padding: 2px 4px; }
.main { min-width: 0; }
@media (max-width: 860px) {
  .shell { grid-template-columns: 1fr; }
  .side { position: static; height: auto; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 18px; padding: 14px 18px; border-right: 0; border-bottom: 1px solid var(--line); }
  nav { grid-auto-flow: column; gap: 14px; }
  .nav-later, .side-foot .me { display: none; }
  .side-foot { margin: 0; grid-auto-flow: column; gap: 14px; }
}
</style>
