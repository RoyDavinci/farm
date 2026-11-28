-- Limits on looking things up by short codes (shop bill codes, serial numbers), so nobody can
-- work through every code to read others' bills or harvest genuine serial numbers.
CREATE TABLE guess_attempts(
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guess_attempts_user_idx ON guess_attempts(user_id, kind, created_at);
