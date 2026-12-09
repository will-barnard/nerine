-- Inquiries from the storefront's contact form. Squarespace emailed these;
-- here they're stored first (so nothing is lost if mail fails) and shown in
-- petal hq. Email notification is a later addition.
CREATE TABLE contact_messages (
  id          SERIAL PRIMARY KEY,
  form        TEXT NOT NULL DEFAULT 'contact',
  page        TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL DEFAULT '',
  -- Every field as submitted, keyed by the form's own labels, since the shop
  -- can change the form's fields without a schema change.
  fields      JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip          TEXT NOT NULL DEFAULT '',
  user_agent  TEXT NOT NULL DEFAULT '',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX contact_messages_created_idx ON contact_messages (created_at DESC);
