// Stripe → us. Mounted in index.js BEFORE the API's JSON parser: signature
// verification needs the exact raw bytes Stripe signed, and express.json()
// would consume and re-serialise them.
//
// Point the Stripe webhook at https://<storefront>/api/stripe/webhook with
// events: checkout.session.completed, checkout.session.async_payment_succeeded,
// checkout.session.async_payment_failed, checkout.session.expired.
const express = require('express');
const payments = require('../services/payments');
const checkout = require('../services/checkout');

const router = express.Router();

router.post('/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res, next) => {
  try {
    const event = payments.verifyWebhook(req.body, req.get('stripe-signature'));
    const session = event.data.object;
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        // "completed" with payment_status 'unpaid' = a delayed method (bank
        // debit) still settling; wait for async_payment_succeeded.
        if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') {
          await checkout.markPaid(session.id, {
            amountTotal: session.amount_total,
            tax: session.total_details?.amount_tax || 0,
            paymentIntent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id,
          });
        }
        break;
      case 'checkout.session.expired':
        await checkout.markClosed(session.id, 'expired');
        break;
      case 'checkout.session.async_payment_failed':
        await checkout.markClosed(session.id, 'cancelled');
        break;
      default:
        // Other events are fine to receive; acknowledging stops Stripe retrying.
        break;
    }
    res.json({ received: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
