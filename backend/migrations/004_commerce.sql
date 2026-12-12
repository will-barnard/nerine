-- Commerce: catalog, web orders, media.
--
-- The catalog starts as an import of the Squarespace store (storefront
-- site.json) and is edited in petal hq from then on. Web orders share the
-- `orders` / `order_items` tables with the imported Squarespace history
-- (source = 'web' vs 'squarespace'), so reporting and the subscription views
-- keep working across the switch.

CREATE TABLE categories (
  slug        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  -- Hidden categories keep their page (e.g. valentines between seasons) but
  -- drop out of the shop's category list.
  hidden      BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE products (
  id           SERIAL PRIMARY KEY,
  -- Slugs are Squarespace's (ugly but already in search results and links).
  slug         TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',   -- cleaned HTML
  body         TEXT NOT NULL DEFAULT '',
  -- local: flowers, pickup or local delivery only
  -- shippable: can also ship (merch, vessels, the shipping wreath)
  -- digital: no fulfillment date or address (gift cards)
  fulfillment  TEXT NOT NULL DEFAULT 'local' CHECK (fulfillment IN ('local', 'shippable', 'digital')),
  -- false = shown but not sold online, with not_purchasable_note explaining why
  purchasable  BOOLEAN NOT NULL DEFAULT true,
  not_purchasable_note TEXT NOT NULL DEFAULT '',
  visible      BOOLEAN NOT NULL DEFAULT true,
  options      JSONB NOT NULL DEFAULT '[]'::jsonb,    -- ["Vessel","Size"]
  images       JSONB NOT NULL DEFAULT '[]'::jsonb,    -- [{src, focal?, size?}]
  order_form   TEXT,                                  -- key into settings.order_forms
  seo          JSONB,
  source_id    TEXT,                                  -- Squarespace item id, for re-imports
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE product_categories (
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category    TEXT NOT NULL REFERENCES categories(slug) ON DELETE CASCADE ON UPDATE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, category)
);

CREATE TABLE product_variants (
  id          SERIAL PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku         TEXT NOT NULL UNIQUE,
  options     JSONB NOT NULL DEFAULT '{}'::jsonb,     -- {"Vessel":"vase","Size":"$150"}
  price       INTEGER NOT NULL CHECK (price >= 0),    -- cents
  sale_price  INTEGER CHECK (sale_price >= 0),
  stock       INTEGER CHECK (stock >= 0),             -- NULL = unlimited
  image       TEXT,
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX product_variants_product_idx ON product_variants (product_id);

-- Uploaded files (stored in brew-bucket). Squarespace-era images aren't rows
-- here: they're referenced by key and served from the CDN or the bucket copy.
CREATE TABLE media (
  id            SERIAL PRIMARY KEY,
  key           TEXT NOT NULL UNIQUE,
  filename      TEXT NOT NULL DEFAULT '',
  content_type  TEXT NOT NULL DEFAULT '',
  size          BIGINT NOT NULL DEFAULT 0,
  uploaded_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Web orders ride on the existing orders table.
CREATE SEQUENCE web_order_number START 10001;  -- Squarespace numbers are 5-digit and below ~03000

ALTER TABLE orders
  ADD COLUMN status              TEXT NOT NULL DEFAULT 'paid'
    CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'expired')),
  ADD COLUMN fulfillment_method  TEXT CHECK (fulfillment_method IN ('pickup', 'delivery', 'shipping', 'digital')),
  ADD COLUMN fulfillment_date    DATE,
  ADD COLUMN pickup_location     TEXT,
  ADD COLUMN customer_name       TEXT NOT NULL DEFAULT '',
  ADD COLUMN customer_phone      TEXT NOT NULL DEFAULT '',
  ADD COLUMN recipient           JSONB,          -- {name, phone, address1, address2, city, state, zip}
  ADD COLUMN delivery_zone       TEXT,
  ADD COLUMN order_note          TEXT NOT NULL DEFAULT '',
  ADD COLUMN stripe_session_id   TEXT UNIQUE,
  ADD COLUMN stripe_payment_intent TEXT,
  -- The shop's job flow (replaces claiming printed orders):
  -- new → claimed → made → ready (pickup) / out (delivery/shipping) → done
  ADD COLUMN job_status          TEXT NOT NULL DEFAULT 'new'
    CHECK (job_status IN ('new', 'claimed', 'made', 'ready', 'out', 'done')),
  ADD COLUMN claimed_by          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN staff_notes         TEXT NOT NULL DEFAULT '',
  ADD COLUMN job_updated_at      TIMESTAMPTZ;
CREATE INDEX orders_fulfillment_idx ON orders (fulfillment_date) WHERE source = 'web';

-- Imported Squarespace orders are history, not jobs.
UPDATE orders SET job_status = 'done' WHERE source = 'squarespace';

ALTER TABLE order_items
  ADD COLUMN product_slug  TEXT,
  ADD COLUMN options       JSONB,
  ADD COLUMN fields        JSONB;   -- gift note, order notes… from the product's order form

INSERT INTO settings (key, value) VALUES
  -- Pickup points. Wilmette starts off; the shop decides whether its stand takes pickups.
  ('pickup_locations', '[
    {"id":"humboldt","name":"nerine humboldt","address":"3236 W Division St, Chicago, IL 60651","enabled":true,"window":"12–6 pm"},
    {"id":"wilmette","name":"nerine wilmette","address":"The Arcade at Plaza del Lago, 1515 Sheridan Rd, Wilmette, IL 60091","enabled":false,"window":""}
  ]'::jsonb),
  -- Local delivery zones by zip. Empty until the shop sets their real zones and
  -- fees; checkout offers delivery only once at least one zone exists.
  ('delivery_zones', '[]'::jsonb),
  ('shipping', '{"enabled":false,"flat_rate":1500,"note":"ships within 3–5 business days"}'::jsonb),
  -- Earliest fulfillment: lead_days after today, and today stops counting
  -- after cutoff_hour (shop time).
  ('order_lead', '{"lead_days":1,"cutoff_hour":14,"max_days_ahead":60}'::jsonb)
ON CONFLICT (key) DO NOTHING;
