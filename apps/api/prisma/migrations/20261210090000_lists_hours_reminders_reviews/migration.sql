-- Saved market lists: a buyer's usual shopping, put in the cart in one tap, with an optional
-- weekly reminder (0 = Sunday … 6 = Saturday, Lagos time).
CREATE TABLE shopping_lists (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]',
  repeat_day smallint CHECK (repeat_day BETWEEN 0 AND 6),
  last_reminded_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shopping_lists_user_idx ON shopping_lists(user_id, updated_at DESC);

-- "Pay soon": sent once when an accepted order's reservation is about to run out unpaid.
ALTER TABLE bookings ADD COLUMN pay_reminded_at timestamptz;

-- When a shop is open: {"days":[1,2,3,4,5,6],"open":"07:00","close":"18:00"} (Lagos time).
ALTER TABLE sellers ADD COLUMN opening_hours jsonb;

-- Reviews can carry a photo of what arrived, and whether it was as described.
ALTER TABLE ratings ADD COLUMN photo_url text;
ALTER TABLE ratings ADD COLUMN as_described boolean;
