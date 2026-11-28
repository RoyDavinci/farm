-- Shop checkout: a participating shop's cashier builds an itemised bill from its Ahia catalogue,
-- the buyer scans its QR code (or types its short code), checks the shop and items, and pays
-- from their wallet. The fallback: a buyer picks the shop by Ahia ID and lists what they're
-- buying; the shop must accept before the buyer can pay. Every payment names a shop and a bill.
CREATE TABLE shop_checkouts(
  id text PRIMARY KEY,
  seller_id text NOT NULL REFERENCES users(id),
  buyer_id text REFERENCES users(id),
  source text NOT NULL CHECK (source IN ('CASHIER', 'BUYER_REQUEST')),
  status text NOT NULL
    CHECK (status IN ('PENDING_MERCHANT', 'OPEN', 'PAID', 'EXPIRED', 'CANCELLED', 'DECLINED', 'REFUNDED')),
  lines jsonb NOT NULL,
  total_kobo integer NOT NULL CHECK (total_kobo > 0 AND total_kobo <= 100000000),
  commission_bps integer NOT NULL CHECK (commission_bps BETWEEN 0 AND 10000),
  commission_kobo integer NOT NULL DEFAULT 0,
  has_manual_prices boolean NOT NULL DEFAULT false,
  token text NOT NULL UNIQUE,
  short_code text NOT NULL,
  expires_at timestamptz NOT NULL,
  voucher_kobo integer NOT NULL DEFAULT 0,
  paid_at timestamptz,
  refunded_at timestamptz,
  note text,
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shop_checkouts_seller_idx ON shop_checkouts(seller_id, created_at);
CREATE INDEX shop_checkouts_buyer_idx ON shop_checkouts(buyer_id, created_at);
-- A short code only needs to be unique among bills that can still be paid.
CREATE UNIQUE INDEX shop_checkouts_open_code_idx ON shop_checkouts(short_code)
  WHERE status IN ('OPEN', 'PENDING_MERCHANT');
