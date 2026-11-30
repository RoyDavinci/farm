-- Staff can release a customer's held card top-ups and Ahia credit after calling them back:
-- money credited before this moment is no longer held.
ALTER TABLE users ADD COLUMN hold_released_at timestamptz;
ALTER TABLE users ADD COLUMN hold_released_by text;
