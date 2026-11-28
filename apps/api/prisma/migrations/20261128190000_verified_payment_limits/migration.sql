-- One card payment or top-up can be up to card_payment_max_kobo; buyers with a verified BVN
-- can pay up to card_payment_max_verified_kobo (for cars and other big purchases).
ALTER TABLE settings ADD COLUMN card_payment_max_kobo integer NOT NULL DEFAULT 10000000
  CHECK (card_payment_max_kobo BETWEEN 10000 AND 2000000000);
ALTER TABLE settings ADD COLUMN card_payment_max_verified_kobo integer NOT NULL DEFAULT 500000000
  CHECK (card_payment_max_verified_kobo BETWEEN 10000 AND 2000000000);
