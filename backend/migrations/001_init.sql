-- Initial schema for petal hq (Nerine back office).
--
-- Orders come from Squarespace CSV exports for now. order_id is Squarespace's
-- order number, so re-importing a newer export upserts in place (fulfillment
-- status changes, refunds) instead of duplicating. When the Stripe storefront
-- replaces Squarespace, its orders land in these same tables with source='stripe'.

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE imports (
  id            SERIAL PRIMARY KEY,
  filename      TEXT NOT NULL DEFAULT '',
  row_count     INTEGER NOT NULL,
  order_count   INTEGER NOT NULL,
  new_orders    INTEGER NOT NULL DEFAULT 0,
  -- Newest order timestamp in the file. Subscription status is judged against
  -- this rather than "today" so a week-old export doesn't make everyone look lapsed.
  data_as_of    TIMESTAMPTZ,
  imported_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  order_id            TEXT PRIMARY KEY,
  source              TEXT NOT NULL DEFAULT 'squarespace',
  email               TEXT NOT NULL DEFAULT '',
  financial_status    TEXT NOT NULL DEFAULT '',
  fulfillment_status  TEXT NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ,
  paid_at             TIMESTAMPTZ,
  fulfilled_at        TIMESTAMPTZ,
  cancelled_at        TIMESTAMPTZ,
  currency            TEXT NOT NULL DEFAULT 'USD',
  subtotal            NUMERIC(10,2) NOT NULL DEFAULT 0,
  shipping            NUMERIC(10,2) NOT NULL DEFAULT 0,
  taxes               NUMERIC(10,2) NOT NULL DEFAULT 0,
  amount_refunded     NUMERIC(10,2) NOT NULL DEFAULT 0,
  total               NUMERIC(10,2) NOT NULL DEFAULT 0,
  discount_code       TEXT NOT NULL DEFAULT '',
  discount_amount     NUMERIC(10,2) NOT NULL DEFAULT 0,
  shipping_method     TEXT NOT NULL DEFAULT '',
  billing_name        TEXT NOT NULL DEFAULT '',
  billing_phone       TEXT NOT NULL DEFAULT '',
  shipping_name       TEXT NOT NULL DEFAULT '',
  shipping_address1   TEXT NOT NULL DEFAULT '',
  shipping_address2   TEXT NOT NULL DEFAULT '',
  shipping_city       TEXT NOT NULL DEFAULT '',
  shipping_zip        TEXT NOT NULL DEFAULT '',
  shipping_province   TEXT NOT NULL DEFAULT '',
  shipping_country    TEXT NOT NULL DEFAULT '',
  shipping_phone      TEXT NOT NULL DEFAULT '',
  private_notes       TEXT NOT NULL DEFAULT '',
  gift_note           TEXT NOT NULL DEFAULT '',
  -- Every column of the original export row, so nothing is lost while the
  -- schema is still settling (the export has ~40 per-jurisdiction tax columns).
  raw                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  import_id           INTEGER REFERENCES imports(id) ON DELETE SET NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_email_idx ON orders (lower(email));
CREATE INDEX orders_created_idx ON orders (created_at);

CREATE TABLE order_items (
  id                  SERIAL PRIMARY KEY,
  order_id            TEXT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  line_no             INTEGER NOT NULL,
  quantity            INTEGER NOT NULL DEFAULT 1,
  name                TEXT NOT NULL DEFAULT '',
  price               NUMERIC(10,2) NOT NULL DEFAULT 0,
  sku                 TEXT NOT NULL DEFAULT '',
  variant             TEXT NOT NULL DEFAULT '',
  fulfillment_status  TEXT NOT NULL DEFAULT '',
  UNIQUE (order_id, line_no)
);
CREATE INDEX order_items_name_idx ON order_items (lower(name));

-- Squarespace has no subscription object in its order export — each billing
-- cycle is just another order. Cadence, delivery day and status are inferred
-- from charge history at read time; this table only holds what staff override.
-- Keyed by lower(email) because that is the only stable subscriber identity
-- the export gives us.
CREATE TABLE subscription_overrides (
  email             TEXT PRIMARY KEY,
  cadence           TEXT CHECK (cadence IN ('weekly', 'biweekly', 'monthly')),
  delivery_weekday  SMALLINT CHECK (delivery_weekday BETWEEN 0 AND 6),  -- 0 = Sunday
  status            TEXT CHECK (status IN ('active', 'paused', 'cancelled')),
  notes             TEXT NOT NULL DEFAULT '',
  updated_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Days the shop is not delivering (holidays, vacations).
CREATE TABLE closures (
  date        DATE PRIMARY KEY,
  label       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A planned exception to one projected delivery. original_date is the date the
-- schedule projected; the row moves it (new_date) or skips it. These are a
-- planning record only — they do NOT change billing in Squarespace.
CREATE TABLE schedule_changes (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL,
  original_date  DATE NOT NULL,
  action         TEXT NOT NULL CHECK (action IN ('move', 'skip')),
  new_date       DATE,
  note           TEXT NOT NULL DEFAULT '',
  notified       BOOLEAN NOT NULL DEFAULT false,
  created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email, original_date),
  CHECK ((action = 'move' AND new_date IS NOT NULL) OR (action = 'skip' AND new_date IS NULL))
);

CREATE TABLE settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);

-- Thursday–Sunday matches "pick up and delivery are available thursday-sunday"
-- on nerinefloral.com. Capacity is a soft warning threshold, not a hard limit.
INSERT INTO settings (key, value) VALUES
  ('delivery_weekdays', '[4,5,6,0]'::jsonb),
  ('daily_capacity', '12'::jsonb),
  ('subscription_product_names', '["The Subscription"]'::jsonb);
