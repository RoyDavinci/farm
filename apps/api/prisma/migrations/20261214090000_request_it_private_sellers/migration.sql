-- Request It: verified sellers are asked first; others are held back and alerted later only if
-- too few quotes came in. Sellers stay anonymous to the buyer until a quote is accepted.
ALTER TABLE product_request_sellers ADD COLUMN held_until TIMESTAMPTZ;
CREATE INDEX product_request_sellers_held_idx ON product_request_sellers(held_until) WHERE held_until IS NOT NULL;

ALTER TABLE product_request_offers ADD COLUMN accepted_at TIMESTAMPTZ;
