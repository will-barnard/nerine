-- Weekly closed days + per-date exceptions.
--
-- The shop is closed every Monday and Tuesday. That's a weekly rule
-- (settings.closed_weekdays), and any single date can override it either way:
-- 'closed' for a holiday that falls on an open day, 'open' to work a Monday
-- or Tuesday as a one-off (say, the Tuesday before Christmas).
--
-- The old closures table becomes day_overrides; every existing row was a
-- closure, so they keep status 'closed'.

ALTER TABLE closures RENAME TO day_overrides;
ALTER TABLE day_overrides RENAME CONSTRAINT closures_pkey TO day_overrides_pkey;
ALTER TABLE day_overrides
  ADD COLUMN status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'open'));

INSERT INTO settings (key, value) VALUES ('closed_weekdays', '[1,2]'::jsonb)
ON CONFLICT (key) DO NOTHING;
