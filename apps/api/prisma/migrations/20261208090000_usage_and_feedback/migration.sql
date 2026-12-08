-- How people use Ahia, kept privacy-conscious: what was opened or finished, never what was typed,
-- where someone was, or what they bought. Used to decide what to keep, improve or reconsider.
CREATE TABLE usage_events (
  id text PRIMARY KEY,
  -- The account, when signed in. Staff only ever see totals, never one person's activity.
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  -- A one-way hash of the app's install id, so repeat visits count without an account.
  visitor_key text NOT NULL,
  name text NOT NULL CHECK (name IN (
    'screen.view','service.open','directory.no_match','search','listing.view',
    'activity.start','activity.done','feedback.open')),
  target text,
  detail text,
  source text,
  platform text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_events_name_idx ON usage_events(name, created_at);
CREATE INDEX usage_events_created_idx ON usage_events(created_at);

-- What people tell Ahia from inside the app.
CREATE TABLE app_feedback (
  id text PRIMARY KEY,
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  visitor_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('confusing','problem','suggestion','request','praise')),
  message text NOT NULL,
  rating smallint CHECK (rating BETWEEN 1 AND 5),
  screen text,
  contact text,
  platform text,
  app_version text,
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','REVIEWED','ACTIONED')),
  staff_note text,
  reviewed_by text REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_feedback_status_idx ON app_feedback(status, created_at DESC);
