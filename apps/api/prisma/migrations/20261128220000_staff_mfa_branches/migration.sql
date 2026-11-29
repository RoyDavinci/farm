-- Staff sign-in second step: an authenticator-app secret (encrypted) per staff account, and when
-- each session last passed the check.
ALTER TABLE users ADD COLUMN totp_secret_enc text;
ALTER TABLE users ADD COLUMN totp_enabled_at timestamptz;
ALTER TABLE users ADD COLUMN totp_last_step bigint;
ALTER TABLE sessions ADD COLUMN mfa_at timestamptz;

-- Brand branches: a name for each authorised shop, e.g. "Jendol Ikeja".
ALTER TABLE brand_authorisations ADD COLUMN branch_name text;

-- Evidence photos (delivery proof, claims, disputes) are served only to the people involved.
ALTER TABLE media ADD COLUMN private boolean NOT NULL DEFAULT false;
