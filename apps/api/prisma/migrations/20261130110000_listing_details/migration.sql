-- Category-based product details (size, how to use, ingredients, care…), shown as sections.
ALTER TABLE listings ADD COLUMN details jsonb NOT NULL DEFAULT '{}';
