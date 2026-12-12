// Storefront checkout. Public (no sign-in); every number is recomputed on the
// server from the database, so the browser only ever says *what* it wants.
const express = require('express');
const fulfillment = require('../services/fulfillment');
const checkout = require('../services/checkout');

const router = express.Router();

function storefrontUrl(req) {
  // Explicit is better: behind two proxies the Host header is whichever domain
  // the shopper used, which is right for the storefront but not if petal hq
  // ever calls this. PUBLIC_STOREFRONT_URL pins it.
  return (process.env.PUBLIC_STOREFRONT_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

// Cheap per-IP limiter: checkout creates rows and Stripe sessions, so a bot
// hammering it should hit a wall well before either matters.
const hits = new Map();
function limit(req, res, next) {
  const now = Date.now();
  const recent = (hits.get(req.ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 20) return res.status(429).json({ error: 'too many checkout attempts. please wait a few minutes.' });
  recent.push(now);
  hits.set(req.ip, recent);
  if (hits.size > 5000) hits.clear();
  next();
}

// What the checkout page can offer for this cart: methods, locations, dates.
router.post('/checkout/options', async (req, res, next) => {
  try {
    const cart = await checkout.priceCart(req.body.lines);
    res.json({ ...(await fulfillment.options(cart.kinds)), subtotal: cart.subtotal });
  } catch (err) {
    next(err);
  }
});

// Price the full order (fees included) without creating anything.
router.post('/checkout/quote', async (req, res, next) => {
  try {
    const q = await checkout.quote(req.body);
    res.json({
      subtotal: q.subtotal, fees: q.fees, total: q.total,
      taxNote: process.env.STRIPE_AUTOMATIC_TAX === '1' ? 'tax is added at payment' : null,
      items: q.items.map(({ title, options, unit, qty }) => ({ title, options, unit, qty })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/checkout', limit, async (req, res, next) => {
  try {
    const base = storefrontUrl(req);
    const out = await checkout.startCheckout(req.body, {
      successUrl: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${base}/checkout?cancelled=1`,
    });
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

router.get('/checkout/status', async (req, res, next) => {
  try {
    const s = await checkout.publicStatus(String(req.query.session_id || ''));
    if (!s) return res.status(404).json({ error: 'order not found' });
    res.json({
      orderId: s.order_id, status: s.status, method: s.fulfillment_method,
      date: s.fulfillment_date, location: s.pickup_location, total: Math.round(Number(s.total) * 100),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
