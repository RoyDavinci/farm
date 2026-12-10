-- Request It, upgraded: reference photos, bulk (business) requests, closing reasons, extending,
-- reminders, AI keywords, counter-offers and sellers following categories.
ALTER TABLE product_requests ADD COLUMN photo_url TEXT;
ALTER TABLE product_requests ADD COLUMN bulk BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE product_requests ADD COLUMN business_name TEXT;
ALTER TABLE product_requests ADD COLUMN extended_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_requests ADD COLUMN closed_reason TEXT CHECK (closed_reason IN ('BOUGHT_HERE','ELSEWHERE','NOT_NEEDED'));
ALTER TABLE product_requests ADD COLUMN summary_at TIMESTAMPTZ;
ALTER TABLE product_requests ADD COLUMN expiry_warned_at TIMESTAMPTZ;
ALTER TABLE product_requests ADD COLUMN keywords TEXT[];
CREATE INDEX product_requests_open_idx ON product_requests(expires_at) WHERE status = 'OPEN';

ALTER TABLE product_request_sellers ADD COLUMN nudged_at TIMESTAMPTZ;

ALTER TABLE product_request_offers ADD COLUMN counter_kobo BIGINT CHECK (counter_kobo >= 100);
ALTER TABLE product_request_offers ADD COLUMN counter_status TEXT CHECK (counter_status IN ('PENDING','ACCEPTED','DECLINED'));
ALTER TABLE product_request_offers ADD COLUMN ready_days INTEGER CHECK (ready_days BETWEEN 0 AND 365);
ALTER TABLE product_request_offers ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Categories a seller wants every request for, even without a matching listing yet.
CREATE TABLE seller_request_categories (
  seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (seller_id, category)
);
CREATE INDEX seller_request_categories_category_idx ON seller_request_categories(category);
