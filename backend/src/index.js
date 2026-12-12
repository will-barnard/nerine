const express = require('express');
const { migrate } = require('./db');
const { loadUser, requireUser } = require('./middleware/auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 2); // admin nginx, then Beachhead's nginx-proxy

// Process-only health check: Beachhead polls it during deploys, and a check
// that touched the database would turn a slow query into a failed deploy.
app.get('/healthz', (_req, res) => res.json({ ok: true }));

const api = express.Router();
// Bodies are parsed deliberately, not globally:
//  - the Stripe webhook needs the raw bytes for its signature check,
//  - photo uploads stream straight through to brew-bucket,
//  - the CSV import takes text/csv.
// So those routers mount before the JSON parser (the CSV one opts out by
// content type).
api.use(require('./routes/stripe-webhook'));
api.use(loadUser);
api.use(require('./routes/media')); // GET public, POST staff (raw image body)
api.use(require('./routes/catalog')); // GET /catalog public; staff routes check sign-in themselves (import takes a 5 MB body)
api.use(express.json({ limit: '1mb' }));
api.use(require('./routes/auth')); // status/setup/login are public; /users checks admin itself
// Storefront-facing routes: no sign-in.
api.use(require('./routes/public'));
api.use(require('./routes/checkout'));

api.use(requireUser);
api.use(require('./routes/imports'));
api.use(require('./routes/subscriptions'));
api.use(require('./routes/schedule'));
api.use(require('./routes/messages'));
api.use(require('./routes/orders'));

// Deferred: the designer's content suite (moodboards, proposals) lands here as
// its own route file.
api.all(['/designs', '/designs/*'], (_req, res) =>
  res.status(501).json({ error: 'Not built yet — the design suite is planned for a later phase' })
);

api.use((_req, res) => res.status(404).json({ error: 'Not found' }));

app.use('/api', api);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Server error' : err.message });
});

const PORT = Number(process.env.PORT || 3001);

migrate()
  .then(() => {
    const server = app.listen(PORT, () => console.log(`[nerine] api listening on :${PORT}`));
    // Photo uploads from a phone on shop wifi can be slow; don't let Node's
    // default socket timeout cut one in half.
    server.requestTimeout = 15 * 60 * 1000;
  })
  .catch((err) => {
    console.error('[nerine] failed to start:', err.message);
    process.exit(1);
  });
