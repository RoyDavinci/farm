-- A shop bill can be paid by card at the provider, not only from the wallet.
ALTER TABLE funding DROP CONSTRAINT funding_purpose_check;
ALTER TABLE funding ADD CONSTRAINT funding_purpose_check
  CHECK (purpose IN ('wallet','booking','delivery','subscription','shop_checkout'));
