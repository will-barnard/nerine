// Stripe Checkout (hosted). We build the order and the price ourselves; Stripe
// takes the payment (cards, Apple/Google Pay, and Klarna/Afterpay if turned on
// in the Stripe dashboard) and tells us via webhook.
//
// PAYMENTS_MODE=fake skips Stripe for local development: the order is marked
// paid immediately. It refuses to run with NODE_ENV=production, so a missing
// key in production fails loudly instead of giving flowers away.

let stripeClient = null;

function mode() {
  if (process.env.PAYMENTS_MODE === 'fake') {
    if (process.env.NODE_ENV === 'production') {
      throw Object.assign(new Error('PAYMENTS_MODE=fake is not allowed in production'), { status: 500 });
    }
    return 'fake';
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    throw Object.assign(new Error('payments are not configured (set STRIPE_SECRET_KEY)'), { status: 503 });
  }
  return 'stripe';
}

function stripe() {
  stripeClient ||= require('stripe')(process.env.STRIPE_SECRET_KEY);
  return stripeClient;
}

const describe = (options) => Object.values(options || {}).filter(Boolean).join(' / ');

// items: [{title, options, unit, qty}], fees: [{name, amount}]
async function createSession({ order, items, fees, customerEmail, successUrl, cancelUrl }) {
  if (mode() === 'fake') {
    const id = `fake_${order.order_id}`;
    return { id, url: successUrl.replace('{CHECKOUT_SESSION_ID}', id), fake: true };
  }
  const line_items = [
    ...items.map((i) => ({
      quantity: i.qty,
      price_data: {
        currency: 'usd',
        unit_amount: i.unit,
        product_data: { name: i.title.toLowerCase(), ...(describe(i.options) ? { description: describe(i.options) } : {}) },
        ...(process.env.STRIPE_AUTOMATIC_TAX === '1' ? { tax_behavior: 'exclusive' } : {}),
      },
    })),
    ...fees.filter((f) => f.amount > 0).map((f) => ({
      quantity: 1,
      price_data: { currency: 'usd', unit_amount: f.amount, product_data: { name: f.name } },
    })),
  ];
  const session = await stripe().checkout.sessions.create({
    mode: 'payment',
    line_items,
    customer_email: customerEmail,
    client_reference_id: order.order_id,
    metadata: { order_id: order.order_id },
    payment_intent_data: { description: `nerine order #${order.order_id}`, metadata: { order_id: order.order_id } },
    // Stripe Tax must be set up (and registered for Illinois) before turning this on.
    ...(process.env.STRIPE_AUTOMATIC_TAX === '1' ? { automatic_tax: { enabled: true } } : {}),
    // Short expiry so abandoned checkouts release their stock hold quickly.
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
  return { id: session.id, url: session.url };
}

function verifyWebhook(rawBody, signature) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw Object.assign(new Error('STRIPE_WEBHOOK_SECRET is not set'), { status: 500 });
  try {
    return stripe().webhooks.constructEvent(rawBody, signature, secret);
  } catch (e) {
    throw Object.assign(new Error(`webhook signature check failed: ${e.message.split('\n')[0]}`), { status: 400 });
  }
}

module.exports = { mode, createSession, verifyWebhook, stripe };
