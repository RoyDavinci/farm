-- Group chat for the members of a group buy (agreeing collection, sharing out).
CREATE TABLE group_buy_messages (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES group_buys(id),
  sender_id text NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  warning text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX group_buy_messages_group_idx ON group_buy_messages(group_id, created_at);
