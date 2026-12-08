<script setup>
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSession } from '../stores/session';

const session = useSession();
const route = useRoute();
const router = useRouter();

const email = ref('');
const name = ref('');
const password = ref('');
const setupToken = ref('');
const error = ref('');
const busy = ref(false);

onMounted(async () => {
  if (!session.loaded) {
    try {
      await session.refresh();
    } catch (e) {
      error.value = e.message;
    }
  }
});

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    if (session.needsSetup) {
      await session.setup({ email: email.value, name: name.value, password: password.value, setupToken: setupToken.value });
    } else {
      await session.login(email.value, password.value);
    }
    router.replace(route.query.next || '/subscriptions');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="wrap">
    <form class="card box" @submit.prevent="submit">
      <div class="wordmark">nerine</div>
      <p class="muted lead">
        {{ session.needsSetup ? 'Create the first account. It becomes the admin and can add staff afterwards.' : 'Mission control' }}
      </p>
      <label v-if="session.needsSetup" class="field">Your name <input v-model="name" autocomplete="name" /></label>
      <label class="field">Email <input v-model="email" type="email" autocomplete="username" required /></label>
      <label class="field">
        Password
        <input v-model="password" type="password" :autocomplete="session.needsSetup ? 'new-password' : 'current-password'" required />
      </label>
      <label v-if="session.setupTokenRequired" class="field">
        Setup token <input v-model="setupToken" autocomplete="off" required />
      </label>
      <p v-if="error" class="error">{{ error }}</p>
      <button class="primary" :disabled="busy">{{ session.needsSetup ? 'Create admin account' : 'Sign in' }}</button>
    </form>
  </div>
</template>

<style scoped>
.wrap { min-height: 100vh; display: grid; place-items: center; padding: 20px; background: radial-gradient(circle at 30% 20%, #f3e3dc 0, transparent 45%), var(--paper); }
.box { width: 360px; padding: 34px 30px; display: grid; gap: 14px; }
.wordmark { font: 600 46px/1 var(--serif); color: var(--sage); text-align: center; }
.lead { text-align: center; margin: -4px 0 8px; }
button { justify-content: center; padding: 10px; }
</style>
