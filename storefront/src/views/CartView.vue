<script setup>
import { ref } from 'vue';
import { useCart } from '../stores/cart';
import { useSite, money } from '../stores/site';

// Cart page as on Squarespace ("shopping cart", empty state with a
// "continue shopping" button). Checkout is phase 2 (Stripe): the button asks
// the backend, which answers 501 until then, and the message says so plainly.

const cart = useCart();
const site = useSite();
const notice = ref('');
const busy = ref(false);

async function checkout() {
  notice.value = '';
  busy.value = true;
  try {
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines: cart.lines }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 501 || !res.ok) {
      notice.value = 'online checkout is coming soon. to place an order now, email hello@nerinefloral.com or call 312.210.0251.';
      return;
    }
    if (data.url) location.href = data.url;
  } catch {
    notice.value = "we couldn't reach checkout. please try again in a moment.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="cart">
    <h1 class="t-h2">shopping cart</h1>
    <template v-if="!cart.lines.length">
      <p class="empty">you have nothing in your shopping cart.</p>
      <RouterLink to="/shop" class="btn outline">continue shopping</RouterLink>
    </template>
    <template v-else>
      <div class="lines">
        <div v-for="l in cart.lines" :key="l.id" class="line">
          <img v-if="l.image" :src="site.media(l.image, 300)" alt="" />
          <div class="info">
            <RouterLink :to="`/shop/p/${l.slug}`" class="name">{{ l.title }}</RouterLink>
            <div class="opts">{{ Object.values(l.options).filter(Boolean).join(' / ') }}</div>
            <div v-if="l.fields" class="fields">
              <div v-for="(v, k) in l.fields" :key="k" v-show="v && typeof v === 'string'"><span class="k">{{ k }}:</span> <span class="v">{{ v }}</span></div>
            </div>
          </div>
          <div class="qty">
            <button aria-label="decrease" @click="cart.setQty(l.id, l.qty - 1)">–</button>
            <span>{{ l.qty }}</span>
            <button aria-label="increase" @click="cart.setQty(l.id, l.qty + 1)">+</button>
          </div>
          <div class="amt">{{ money(l.price * l.qty) }}</div>
          <button class="rm" aria-label="remove" @click="cart.remove(l.id)">✕</button>
        </div>
      </div>
      <div class="summary">
        <div class="row"><span>subtotal</span><span>{{ money(cart.subtotal) }}</span></div>
        <p class="small">delivery, shipping and tax are calculated at checkout.</p>
        <button class="btn checkout" :disabled="busy" @click="checkout">checkout</button>
        <p v-if="notice" class="notice">{{ notice }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.cart { padding: calc(var(--header-h) + 2vw) var(--gutter) 10vw; min-height: 70vh; }
.empty { margin: 24px 0; }
.lines { margin-top: 28px; border-top: 1px solid var(--rule); }
.line { display: grid; grid-template-columns: 72px 1fr auto 90px 24px; gap: 18px; align-items: center; padding: 16px 0; border-bottom: 1px solid var(--rule); }
.line img { width: 72px; aspect-ratio: 3 / 4; object-fit: cover; }
.name { text-decoration: none; font: 300 var(--h4) / 1.2 var(--font-light); }
.opts, .fields { color: var(--muted); margin-top: 4px; }
.fields .v { text-transform: none; }
.qty { display: flex; align-items: center; gap: 10px; }
.qty button, .rm { background: none; border: 0; cursor: pointer; font-size: 14px; }
.amt { text-align: right; }
.summary { margin: 28px 0 0 auto; max-width: 360px; display: grid; gap: 10px; }
.row { display: flex; justify-content: space-between; font-size: var(--p-lg); }
.small { color: var(--muted); margin: 0; }
.checkout { width: 100%; height: 50px; }
.notice { margin: 4px 0 0; }
@media (max-width: 767px) {
  .cart { padding: calc(var(--header-h) + 24px) var(--gutter-mobile) 14vw; }
  .line { grid-template-columns: 56px 1fr auto; }
  .line img { width: 56px; }
  .amt { grid-column: 2; text-align: left; }
}
</style>
