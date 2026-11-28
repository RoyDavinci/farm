-- Voucher controls: pay by card (the voucher stays "pending payment" until the provider confirms),
-- an optional fee, daily limits per sender, and a freeze staff can put on a suspicious voucher.
ALTER TABLE vouchers DROP CONSTRAINT vouchers_status_check;
ALTER TABLE vouchers ADD CONSTRAINT vouchers_status_check
  CHECK (status IN ('PENDING_PAYMENT', 'ACTIVE', 'FROZEN', 'REDEEMED', 'CANCELLED', 'EXPIRED'));
ALTER TABLE vouchers ADD COLUMN fee_kobo integer NOT NULL DEFAULT 0;
ALTER TABLE vouchers ADD COLUMN frozen_reason text;
ALTER TABLE settings ADD COLUMN voucher_fee_bps integer NOT NULL DEFAULT 0 CHECK (voucher_fee_bps BETWEEN 0 AND 2000);
ALTER TABLE settings ADD COLUMN voucher_daily_limit_kobo integer NOT NULL DEFAULT 20000000 CHECK (voucher_daily_limit_kobo > 0);
ALTER TABLE settings ADD COLUMN voucher_daily_count integer NOT NULL DEFAULT 10 CHECK (voucher_daily_count BETWEEN 1 AND 1000);
ALTER TABLE funding DROP CONSTRAINT funding_purpose_check;
ALTER TABLE funding ADD CONSTRAINT funding_purpose_check
  CHECK (purpose IN ('wallet','booking','delivery','subscription','shop_checkout','voucher'));
