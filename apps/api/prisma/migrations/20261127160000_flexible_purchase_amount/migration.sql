-- Flexible purchase amount ("Price Bid"): for goods sold in portions, the seller accepts any
-- spend between a minimum and maximum, and confirms the quantity before the buyer pays.
-- Admins choose which categories allow it; fixed price stays the default everywhere.
ALTER TABLE catalogue_categories ADD COLUMN flexible_amount boolean NOT NULL DEFAULT false;
UPDATE catalogue_categories SET flexible_amount = true
  WHERE name IN ('Fruit', 'Grains', 'Tubers', 'Vegetables', 'Food & groceries');

ALTER TABLE listings ADD COLUMN pricing_mode text NOT NULL DEFAULT 'fixed'
  CHECK (pricing_mode IN ('fixed', 'flexible_amount'));
ALTER TABLE listings ADD COLUMN flex_min_kobo integer CHECK (flex_min_kobo >= 100);
ALTER TABLE listings ADD COLUMN flex_max_kobo integer CHECK (flex_max_kobo <= 100000000);
ALTER TABLE listings ADD COLUMN flex_step_kobo integer CHECK (flex_step_kobo >= 100);
ALTER TABLE listings ADD CONSTRAINT listings_flexible_range CHECK (
  pricing_mode = 'fixed'
  OR (flex_min_kobo IS NOT NULL AND flex_max_kobo IS NOT NULL AND flex_step_kobo IS NOT NULL
      AND flex_min_kobo <= flex_max_kobo)
);

-- The buyer's chosen spend, and what the seller confirms it buys.
ALTER TABLE bookings ADD COLUMN requested_amount_kobo integer;
ALTER TABLE bookings ADD COLUMN confirmed_quantity text;
