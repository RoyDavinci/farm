-- Photos and videos in chat (stored privately), and "send me a photo/video" requests.
ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','media','media_request'));
ALTER TABLE messages ADD COLUMN media_id TEXT REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN media_url TEXT;
ALTER TABLE messages ADD COLUMN thumbnail_url TEXT;
ALTER TABLE messages ADD COLUMN media_type TEXT CHECK (media_type IN ('IMAGE','VIDEO'));
-- Taken with the camera inside Ahia (as reported by the app), rather than chosen from the gallery.
ALTER TABLE messages ADD COLUMN captured_live BOOLEAN;
-- Set when the photo or video was deleted after 90 days.
ALTER TABLE messages ADD COLUMN media_removed_at TIMESTAMPTZ;
CREATE INDEX messages_media_idx ON messages(created_at) WHERE media_id IS NOT NULL;

-- Chat photos/videos the buyer saw before ordering, kept with the order (and any dispute).
CREATE TABLE booking_media (
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  PRIMARY KEY (booking_id, message_id)
);
CREATE INDEX booking_media_message_idx ON booking_media(message_id);

-- Calls between a rider and the buyer of a delivery, with video.
ALTER TABLE voice_calls ALTER COLUMN conversation_id DROP NOT NULL;
ALTER TABLE voice_calls ADD COLUMN delivery_id TEXT REFERENCES deliveries(id);
ALTER TABLE voice_calls ADD COLUMN video BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE voice_calls ADD CONSTRAINT voice_calls_subject_check CHECK (conversation_id IS NOT NULL OR delivery_id IS NOT NULL);
CREATE UNIQUE INDEX voice_calls_active_delivery_idx ON voice_calls(delivery_id) WHERE status IN ('RINGING','ACCEPTED') AND delivery_id IS NOT NULL;
