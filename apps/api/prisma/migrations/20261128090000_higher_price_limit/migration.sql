-- Higher price limit (₦500,000,000) so cars, land and other big items can be listed and paid for.
-- Prices and order totals move to bigint: integer kobo tops out at about ₦21 million.
-- The price-history trigger watches price_kobo, so it's dropped and recreated around the change.
DROP TRIGGER listings_price_history ON listings;
ALTER TABLE listings DROP CONSTRAINT IF EXISTS listings_flex_max_kobo_check;
ALTER TABLE shop_checkouts DROP CONSTRAINT IF EXISTS shop_checkouts_total_kobo_check;
ALTER TABLE listings ALTER COLUMN price_kobo TYPE bigint, ALTER COLUMN was_price_kobo TYPE bigint, ALTER COLUMN flex_min_kobo TYPE bigint, ALTER COLUMN flex_max_kobo TYPE bigint, ALTER COLUMN flex_step_kobo TYPE bigint;
ALTER TABLE listing_variants ALTER COLUMN price_kobo TYPE bigint;
ALTER TABLE listing_price_history ALTER COLUMN price_kobo TYPE bigint;
ALTER TABLE booking_lines ALTER COLUMN price_kobo TYPE bigint;
ALTER TABLE bookings ALTER COLUMN price_kobo TYPE bigint, ALTER COLUMN total_kobo TYPE bigint, ALTER COLUMN commission_kobo TYPE bigint, ALTER COLUMN offer_price_kobo TYPE bigint, ALTER COLUMN requested_amount_kobo TYPE bigint, ALTER COLUMN voucher_kobo TYPE bigint;
ALTER TABLE disputes ALTER COLUMN refund_kobo TYPE bigint;
ALTER TABLE card_refunds ALTER COLUMN amount_kobo TYPE bigint;
ALTER TABLE funding ALTER COLUMN amount_kobo TYPE bigint, ALTER COLUMN refunded_kobo TYPE bigint;
ALTER TABLE group_buys ALTER COLUMN full_price_kobo TYPE bigint, ALTER COLUMN share_price_kobo TYPE bigint;
ALTER TABLE group_buy_members ALTER COLUMN paid_kobo TYPE bigint;
ALTER TABLE price_watches ALTER COLUMN baseline_kobo TYPE bigint;
ALTER TABLE product_request_offers ALTER COLUMN price_kobo TYPE bigint;
ALTER TABLE product_requests ALTER COLUMN budget_kobo TYPE bigint;
ALTER TABLE shop_checkouts ALTER COLUMN total_kobo TYPE bigint, ALTER COLUMN commission_kobo TYPE bigint, ALTER COLUMN voucher_kobo TYPE bigint;
ALTER TABLE shipments ALTER COLUMN declared_value_kobo TYPE bigint;
ALTER TABLE listings ADD CONSTRAINT listings_flex_max_kobo_check CHECK (flex_max_kobo <= 50000000000);
ALTER TABLE shop_checkouts ADD CONSTRAINT shop_checkouts_total_kobo_check CHECK (total_kobo > 0 AND total_kobo <= 50000000000);
CREATE TRIGGER listings_price_history AFTER INSERT OR UPDATE OF price_kobo ON listings
  FOR EACH ROW EXECUTE FUNCTION record_listing_price();
