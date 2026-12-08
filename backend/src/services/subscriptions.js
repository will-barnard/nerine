// Subscriber inference from Squarespace order history.
//
// Squarespace's order export has no subscription object: every billing cycle
// of "The Subscription" is just another order. So a subscriber here is "an
// email address that has bought the subscription product", and everything
// else is read off the charge history:
//
//   cadence   — median gap between recent charges on the current plan
//               (7 → weekly, 14 → biweekly, ~30 → monthly)
//   weekday   — the day in the variant ("vase/friday/$100") if there is one,
//               else the day their orders usually get fulfilled, else Thursday
//   status    — active if the last charge is recent enough for the cadence,
//               judged against the export's newest order, not today
//
// Each inference reports its `source` so the UI can flag guesses, and staff can
// override any of them (subscription_overrides). When the Stripe storefront
// lands, real subscription records replace this inference — the shape returned
// here is what the views depend on, so keep it stable.

const { pool, getSetting } = require('../db');
const D = require('./dates');

const CADENCE_DAYS = { weekly: 7, biweekly: 14, monthly: 30 };

function parseVariant(variant) {
  const parts = String(variant || '')
    .split('/')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const out = { variant: variant || '', style: null, day: null, price: null };
  for (const p of parts) {
    if (p === 'vase' || p === 'wrapped') out.style = p;
    else if (D.WEEKDAYS.includes(p)) out.day = D.WEEKDAYS.indexOf(p);
    else if (/^\$\d/.test(p)) out.price = Number(p.slice(1));
  }
  return out;
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function classifyGap(days) {
  if (days <= 10) return 'weekly';
  if (days <= 20) return 'biweekly';
  return 'monthly';
}

function intervalsOf(dates) {
  const uniq = [...new Set(dates)];
  const out = [];
  for (let i = 1; i < uniq.length; i++) out.push(D.diffDays(uniq[i - 1], uniq[i]));
  return out;
}

function inferCadence(charges, currentVariant) {
  // Customers change plans (e.g. biweekly $100 → monthly $150), so only the
  // trailing run of charges on the current variant describes the current cadence.
  const segment = [];
  for (let i = charges.length - 1; i >= 0; i--) {
    const v = charges[i].variant;
    if (v && v !== currentVariant) break;
    segment.unshift(charges[i]);
  }
  const segGaps = intervalsOf(segment.map((c) => c.date)).slice(-6);
  if (segGaps.length) {
    const m = median(segGaps);
    return { kind: classifyGap(m), source: 'inferred', medianGap: m, sample: segGaps.length };
  }
  const allGaps = intervalsOf(charges.map((c) => c.date)).slice(-3);
  if (allGaps.length) {
    // Plan changed on the most recent charge: previous plan's rhythm is a guess.
    return { kind: classifyGap(median(allGaps)), source: 'guessed', medianGap: median(allGaps), sample: allGaps.length };
  }
  // A single charge. Monthly is the only cadence that wouldn't have charged
  // again in most cases — but it's a guess and the UI says so.
  return { kind: 'monthly', source: 'guessed', medianGap: null, sample: 0 };
}

function inferWeekday(charges, plan) {
  if (plan.day !== null) return { value: plan.day, source: 'variant' };
  const recent = charges.filter((c) => c.fulfilledDate && c.fulfilledDate >= c.date).slice(-8);
  if (recent.length >= 2) {
    const counts = {};
    for (const c of recent) {
      const wd = D.weekday(c.fulfilledDate);
      counts[wd] = (counts[wd] || 0) + 1;
    }
    const [wd, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (n / recent.length >= 0.5) return { value: Number(wd), source: 'history' };
  }
  return { value: 4, source: 'default' }; // Thursday: the shop's main delivery day
}

function inferStatus(lastDate, cadenceKind, asOf) {
  const days = CADENCE_DAYS[cadenceKind];
  // Allow one missed/late cycle's worth of slack before calling it lapsed.
  const grace = days + Math.max(5, Math.round(days / 2));
  return D.diffDays(lastDate, asOf) <= grace ? 'active' : 'lapsed';
}

function nextChargeAfter(lastDate, cadenceKind, k = 1) {
  if (cadenceKind === 'monthly') return D.addMonths(lastDate, k);
  return D.addDays(lastDate, CADENCE_DAYS[cadenceKind] * k);
}

async function dataAsOf() {
  const { rows } = await pool.query(
    `SELECT (max(created_at) AT TIME ZONE $1)::date AS as_of FROM orders`,
    [D.SHOP_TZ]
  );
  return rows[0].as_of || D.todayInShopTz();
}

async function loadCharges() {
  const names = (await getSetting('subscription_product_names', ['The Subscription'])).map((n) =>
    n.trim().toLowerCase()
  );
  const { rows } = await pool.query(
    `SELECT lower(o.email) AS email, o.order_id,
            (o.created_at AT TIME ZONE $2)::date AS date,
            (o.fulfilled_at AT TIME ZONE $2)::date AS fulfilled_date,
            o.financial_status, o.fulfillment_status, o.total, o.shipping_method,
            o.shipping_name, o.billing_name, o.shipping_address1, o.shipping_address2,
            o.shipping_city, o.shipping_zip, o.shipping_province, o.shipping_phone, o.billing_phone,
            o.private_notes, o.gift_note,
            i.variant, i.price, i.quantity
       FROM order_items i JOIN orders o USING (order_id)
      WHERE lower(trim(i.name)) = ANY($1) AND o.email <> ''
      ORDER BY o.created_at, o.order_id`,
    [names, D.SHOP_TZ]
  );
  return rows;
}

async function loadOverrides() {
  const { rows } = await pool.query('SELECT * FROM subscription_overrides');
  return new Map(rows.map((r) => [r.email, r]));
}

function buildSubscriber(email, rows, asOf, override) {
  const charges = rows.map((r) => ({
    orderId: r.order_id,
    date: r.date,
    fulfilledDate: r.fulfilled_date,
    financialStatus: (r.financial_status || '').toLowerCase(),
    fulfillmentStatus: (r.fulfillment_status || '').toLowerCase(),
    variant: r.variant,
    price: r.price * (r.quantity || 1),
    total: r.total,
  }));
  const last = rows[rows.length - 1];
  const pick = (field) => [...rows].reverse().find((r) => r[field])?.[field] || '';

  const currentVariant = [...charges].reverse().find((c) => c.variant)?.variant || '';
  const plan = parseVariant(currentVariant);
  if (plan.price === null) plan.price = last.price;

  const inferred = {
    cadence: inferCadence(charges, currentVariant),
    weekday: inferWeekday(charges, plan),
  };
  const cadence = override?.cadence
    ? { kind: override.cadence, source: 'manual', medianGap: inferred.cadence.medianGap }
    : inferred.cadence;
  const weekday =
    override?.delivery_weekday !== null && override?.delivery_weekday !== undefined
      ? { value: override.delivery_weekday, source: 'manual' }
      : inferred.weekday;

  const lastCharge = charges[charges.length - 1].date;
  const inferredStatus = inferStatus(lastCharge, cadence.kind, asOf);
  const status = override?.status
    ? { value: override.status, source: 'manual', inferred: inferredStatus }
    : { value: inferredStatus, source: 'inferred', inferred: inferredStatus };

  const paid = charges.filter((c) => c.financialStatus !== 'refunded');
  const needsReview =
    cadence.source === 'guessed' || (status.source === 'inferred' && status.value === 'active' && charges.length < 2);

  return {
    email,
    name: pick('shipping_name') || pick('billing_name') || email,
    phone: pick('shipping_phone') || pick('billing_phone'),
    address: {
      line1: last.shipping_address1,
      line2: last.shipping_address2,
      city: last.shipping_city,
      zip: last.shipping_zip,
      province: last.shipping_province,
    },
    shippingMethod: last.shipping_method,
    plan,
    cadence,
    weekday,
    status,
    needsReview,
    firstCharge: charges[0].date,
    lastCharge,
    nextCharge: status.value === 'active' ? nextChargeAfter(lastCharge, cadence.kind) : null,
    chargeCount: charges.length,
    refundedCount: charges.length - paid.length,
    lifetimeValue: Math.round(paid.reduce((s, c) => s + (c.price || 0), 0) * 100) / 100,
    notes: override?.notes || '',
    charges,
  };
}

async function listSubscribers() {
  const [rows, overrides, asOf] = await Promise.all([loadCharges(), loadOverrides(), dataAsOf()]);
  const byEmail = new Map();
  for (const r of rows) {
    if (!byEmail.has(r.email)) byEmail.set(r.email, []);
    byEmail.get(r.email).push(r);
  }
  const subscribers = [...byEmail.entries()].map(([email, rs]) =>
    buildSubscriber(email, rs, asOf, overrides.get(email))
  );
  return { asOf, subscribers };
}

function summarize(subscribers) {
  const active = subscribers.filter((s) => s.status.value === 'active');
  const perWeek = { weekly: 1, biweekly: 0.5, monthly: 12 / 52 };
  return {
    total: subscribers.length,
    active: active.length,
    byCadence: Object.fromEntries(
      Object.keys(CADENCE_DAYS).map((k) => [k, active.filter((s) => s.cadence.kind === k).length])
    ),
    // Expected subscription revenue per week from active subscribers, pre-tax.
    weeklyRevenue: Math.round(active.reduce((s, x) => s + (x.plan.price || 0) * perWeek[x.cadence.kind], 0)),
    needsReview: subscribers.filter((s) => s.needsReview && s.status.value === 'active').length,
  };
}

module.exports = {
  CADENCE_DAYS,
  parseVariant,
  inferCadence,
  inferWeekday,
  nextChargeAfter,
  listSubscribers,
  summarize,
  dataAsOf,
};
