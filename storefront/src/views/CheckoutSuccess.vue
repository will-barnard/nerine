<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useCart } from '../stores/cart';
import { money } from '../stores/site';

// Where Stripe sends people after paying. The order is marked paid by
// Stripe's webhook, which can land a second or two after the redirect, so
// poll briefly before saying anything definite.
const route = useRoute();
const cart = useCart();
const status = ref(null);
const gaveUp = ref(false);
let timer;
let tries = 0;

async function check() {
  try {
    const res = await fetch(`/api/checkout/status?session_id=${encodeURIComponent(route.query.session_id || '')}`);
    if (res.ok) status.value = await res.json();
  } catch {
    /* keep polling */
  }
  if (status.value?.status === 'paid') {
    cart.clear();
    return;
  }
  if (++tries >= 15) {
    gaveUp.value = true;
    return;
  }
  timer = setTimeout(check, 1500);
}
onMounted(check);
onUnmounted(() => clearTimeout(timer));

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const when = computed(() => {
  const d = status.value?.date;
  if (!d) return '';
  const x = new Date(`${d}T12:00:00Z`);
  return `${WD[x.getUTCDay()]}, ${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`;
});
</script>

<template>
  <section class="done">
    <template v-if="status?.status === 'paid'">
      <h1 class="t-h2">thank you.</h1>
      <p class="t-h4">order #{{ status.orderId }} · {{ money(status.total) }}</p>
      <p v-if="status.method === 'pickup'">your order will be ready for pickup on {{ when }}. we’ll email you when it’s ready.</p>
      <p v-else-if="status.method === 'delivery'">we’ll deliver it on {{ when }}.</p>
      <p v-else-if="status.method === 'shipping'">we’ll email you when it ships.</p>
      <p v-else>your receipt is on its way to your inbox.</p>
      <RouterLink to="/shop" class="btn outline">continue shopping</RouterLink>
    </template>
    <template v-else-if="status?.status === 'expired' || status?.status === 'cancelled'">
      <h1 class="t-h2">payment didn’t go through</h1>
      <p>nothing was charged. <RouterLink to="/checkout">try again</RouterLink>.</p>
    </template>
    <template v-else-if="gaveUp">
      <h1 class="t-h2">thank you.</h1>
      <p>we’re still confirming your payment. you’ll get an email receipt shortly; if it doesn’t arrive, email hello@nerinefloral.com.</p>
    </template>
    <template v-else>
      <h1 class="t-h2">confirming your order…</h1>
    </template>
  </section>
</template>

<style scoped>
.done { padding: calc(var(--header-h) + 6vw) var(--gutter) 12vw; min-height: 70vh; display: grid; gap: 16px; align-content: start; justify-items: start; max-width: 720px; }
.done p { margin: 0; }
@media (max-width: 767px) { .done { padding: calc(var(--header-h) + 60px) var(--gutter-mobile) 20vw; } }
</style>
