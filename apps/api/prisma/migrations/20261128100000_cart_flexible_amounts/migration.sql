-- Flexible-amount items can go in the cart: the line keeps the amount the buyer chose.
ALTER TABLE cart_items ADD COLUMN amount_kobo bigint CHECK (amount_kobo > 0);
