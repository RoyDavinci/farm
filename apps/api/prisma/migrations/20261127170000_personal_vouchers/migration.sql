-- Personal Voucher (sandbox): a user buys a voucher for someone; the recipient redeems it into a
-- separate, spend-only voucher balance (ledger account voucher_balance), never cash.
ALTER TABLE settings ADD COLUMN voucher_min_kobo integer NOT NULL DEFAULT 100000;
ALTER TABLE settings ADD COLUMN voucher_max_kobo integer NOT NULL DEFAULT 5000000;
ALTER TABLE settings ADD COLUMN voucher_expiry_days integer NOT NULL DEFAULT 365
  CHECK (voucher_expiry_days BETWEEN 1 AND 3650);
-- Who may redeem: anyone holding the code, only the named phone number, or the sender chooses.
ALTER TABLE settings ADD COLUMN voucher_redeem_rule text NOT NULL DEFAULT 'sender_chooses'
  CHECK (voucher_redeem_rule IN ('anyone_with_code', 'named_recipient', 'sender_chooses'));
-- Categories voucher credit can buy; empty means every category.
ALTER TABLE settings ADD COLUMN voucher_categories jsonb NOT NULL DEFAULT '[]';

CREATE TABLE vouchers(
  id text PRIMARY KEY,
  sender_id text NOT NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  amount_kobo integer NOT NULL CHECK (amount_kobo > 0 AND amount_kobo <= 100000000),
  recipient_name text NOT NULL,
  recipient_phone text,
  named_only boolean NOT NULL DEFAULT false,
  message text,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('PENDING_PAYMENT', 'ACTIVE', 'REDEEMED', 'CANCELLED', 'EXPIRED')),
  funding_source text NOT NULL DEFAULT 'wallet',
  expires_at timestamptz NOT NULL,
  redeemed_by text REFERENCES users(id),
  redeemed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT named_only OR recipient_phone IS NOT NULL)
);
CREATE INDEX vouchers_sender_idx ON vouchers(sender_id, created_at);
CREATE INDEX vouchers_redeemer_idx ON vouchers(redeemed_by);
CREATE INDEX vouchers_expiry_idx ON vouchers(expires_at) WHERE status = 'ACTIVE';

-- Failed redemption attempts, for rate limiting code guessing.
CREATE TABLE voucher_attempts(
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX voucher_attempts_user_idx ON voucher_attempts(user_id, created_at);

-- How much of a booking's payment came from voucher credit, so refunds go back there.
ALTER TABLE bookings ADD COLUMN voucher_kobo integer NOT NULL DEFAULT 0 CHECK (voucher_kobo >= 0);
