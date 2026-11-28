-- Each product option can show one of the product's own photos (the gallery jumps to it).
ALTER TABLE listing_variants ADD COLUMN image_url text;

-- Open to offers: the asking price stays on the listing; buyers can offer less and the seller
-- accepts, counters or declines. An optional private lowest price accepts offers automatically.
ALTER TABLE listings ADD COLUMN offers_open boolean NOT NULL DEFAULT false;
-- Kept apart from listings so it can never be sent to buyers with the listing.
CREATE TABLE listing_offer_floors(
  listing_id text PRIMARY KEY REFERENCES listings(id),
  floor_kobo bigint NOT NULL CHECK (floor_kobo > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_offers(
  id text PRIMARY KEY,
  listing_id text NOT NULL REFERENCES listings(id),
  variant_id text NOT NULL REFERENCES listing_variants(id),
  buyer_id text NOT NULL REFERENCES users(id),
  seller_id text NOT NULL REFERENCES users(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  asking_kobo bigint NOT NULL,
  -- Price per unit the buyer offered, and the seller's counter if any.
  price_kobo bigint NOT NULL CHECK (price_kobo > 0),
  counter_kobo bigint CHECK (counter_kobo > 0),
  note text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'COUNTERED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED', 'ORDERED')),
  agreed_kobo bigint,
  auto_accepted boolean NOT NULL DEFAULT false,
  booking_id text REFERENCES bookings(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_offers_seller_idx ON listing_offers(seller_id, status, created_at);
CREATE INDEX listing_offers_buyer_idx ON listing_offers(buyer_id, created_at);
-- One open offer per buyer per product.
CREATE UNIQUE INDEX listing_offers_open_idx ON listing_offers(listing_id, buyer_id)
  WHERE status IN ('PENDING', 'COUNTERED', 'ACCEPTED');
ALTER TABLE bookings ADD COLUMN listing_offer_id text REFERENCES listing_offers(id);
