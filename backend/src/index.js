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
// JSON is parsed per-router rather than globally so the CSV upload route can
// take a raw text/csv body.
api.use(loadUser);
api.use(express.json({ limit: '1mb' }));
api.use(require('./routes/auth')); // status/setup/login are public; /users checks admin itself
// Storefront-facing routes (contact form, checkout seam): no sign-in.
api.use(require('./routes/public'));

api.use(requireUser);
api.use(require('./routes/imports'));
api.use(require('./routes/subscriptions'));
api.use(require('./routes/schedule'));
api.use(require('./routes/messages'));

// Deferred modules — the seams are labelled rather than faked.
// Orders board (print-free job claiming), product management and the
// designer's content suite land here as their own route files.
api.all(['/orders', '/orders/*', '/products', '/products/*'], (_req, res) =>
  res.status(501).json({ error: 'Not built yet — this module is planned for a later phase' })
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
    // CSV uploads are small today, but don't let Node's default socket
    // timeout cut a slow upload from a shop laptop.
    server.requestTimeout = 5 * 60 * 1000;
  })
  .catch((err) => {
    console.error('[nerine] failed to start:', err.message);
    process.exit(1);
  });
