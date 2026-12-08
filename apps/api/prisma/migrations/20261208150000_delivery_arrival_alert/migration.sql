-- "Your rider is almost there": sent once per delivery when the rider nears the drop-off.
ALTER TABLE deliveries ADD COLUMN near_notified_at timestamptz;
