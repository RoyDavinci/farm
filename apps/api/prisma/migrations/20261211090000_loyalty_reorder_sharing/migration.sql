-- "Time to buy again?": last reminder per buyer and product, so each order cycle reminds once.
CREATE TABLE reorder_reminders (
  buyer_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id  TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  reminded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (buyer_id, listing_id)
);

-- Regular buyers a seller lets pay by the end of the week.
CREATE TABLE seller_trusted_buyers (
  seller_id  TEXT NOT NULL REFERENCES sellers(user_id) ON DELETE CASCADE,
  buyer_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, buyer_id)
);

-- Loyalty discount: buyers with this many completed orders get loyalty_bps off.
ALTER TABLE sellers ADD COLUMN loyalty_bps INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_bps BETWEEN 0 AND 5000);
ALTER TABLE sellers ADD COLUMN loyalty_min_orders INTEGER NOT NULL DEFAULT 3 CHECK (loyalty_min_orders BETWEEN 1 AND 100);
ALTER TABLE sellers ADD COLUMN weekly_report_on DATE;

ALTER TABLE bookings ADD COLUMN loyalty_bps INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN pay_by_week BOOLEAN NOT NULL DEFAULT false;
-- "Show me before I pay": the buyer asks, the seller records a short video.
ALTER TABLE bookings ADD COLUMN video_requested_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN proof_video_url TEXT;

-- Shared delivery: a buyer lets neighbours ride along; the window the buyer wants it in.
ALTER TABLE deliveries ADD COLUMN share_ok BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE deliveries ADD COLUMN window_end TIMESTAMPTZ;
