// How an order can be fulfilled: pickup (at an enabled location), local
// delivery (by zip zone), shipping, or nothing (gift cards only), and on which
// dates. Dates come from the same shop calendar as petal hq's schedule
// (weekly closed days + per-date exceptions), so closing a day there closes it
// at checkout too.

const { getSetting } = require('../db');
const D = require('./dates');
const { loadPlanState, makeCalendar } = require('./schedule');

async function loadConfig() {
  const [locations, zones, shipping, lead, state] = await Promise.all([
    getSetting('pickup_locations', []),
    getSetting('delivery_zones', []),
    getSetting('shipping', { enabled: false, flat_rate: 0 }),
    getSetting('order_lead', { lead_days: 1, cutoff_hour: 14, max_days_ahead: 60 }),
    loadPlanState(),
  ]);
  return { locations, zones, shipping, lead, cal: makeCalendar(state) };
}

function shopHourNow() {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: D.SHOP_TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
}

// Earliest date an order placed now can be fulfilled.
function earliestDate(lead) {
  let days = Number(lead.lead_days) || 0;
  if (shopHourNow() >= (Number(lead.cutoff_hour) || 24)) days += 1;
  return D.addDays(D.todayInShopTz(), days);
}

function datesFor(method, cfg) {
  if (method !== 'pickup' && method !== 'delivery') return [];
  const from = earliestDate(cfg.lead);
  const to = D.addDays(D.todayInShopTz(), Number(cfg.lead.max_days_ahead) || 60);
  const out = [];
  for (const d of D.eachDay(from, to)) {
    if (method === 'pickup' ? !cfg.cal.isClosed(d) : cfg.cal.isDeliveryDay(d)) out.push(d);
  }
  return out;
}

const normZip = (z) => String(z || '').trim().slice(0, 5);
function zoneForZip(zones, zip) {
  const z = normZip(zip);
  return zones.find((zone) => (zone.zips || []).map(normZip).includes(z)) || null;
}

// Which methods a cart allows. Flowers (local) can't ship; a cart of only
// shippable/digital items can also ship; a gift-card-only cart needs nothing.
function allowedMethods(kinds, cfg) {
  const set = new Set(kinds);
  if (set.size === 1 && set.has('digital')) return ['digital'];
  const methods = [];
  if (cfg.locations.some((l) => l.enabled)) methods.push('pickup');
  if (cfg.zones.length) methods.push('delivery');
  if (!set.has('local') && cfg.shipping?.enabled) methods.push('shipping');
  return methods;
}

async function options(kinds = ['local']) {
  const cfg = await loadConfig();
  const methods = allowedMethods(kinds, cfg);
  return {
    methods,
    locations: cfg.locations.filter((l) => l.enabled).map(({ id, name, address, window }) => ({ id, name, address, window })),
    deliveryZones: cfg.zones.map(({ id, name, fee, min_order: minOrder }) => ({ id, name, fee, minOrder })),
    shipping: cfg.shipping?.enabled ? { rate: cfg.shipping.flat_rate, note: cfg.shipping.note } : null,
    dates: { pickup: methods.includes('pickup') ? datesFor('pickup', cfg) : [], delivery: methods.includes('delivery') ? datesFor('delivery', cfg) : [] },
  };
}

module.exports = { loadConfig, datesFor, zoneForZip, allowedMethods, options, earliestDate };
