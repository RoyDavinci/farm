import { refundResponses } from './refunds.js';
import { regionResponses } from './regions.js';
import { voiceResponses } from './voice.js';
import { parcelResponses } from './parcels.js';
import { rideResponses } from './rides.js';
import { voucherResponses } from './vouchers.js';
import { offerResponses } from './offers.js';
import { fleetResponses } from './fleets.js';
import { protectionResponses } from './protection.js';
import { staffMfaResponses } from './staff-mfa.js';
import { shopCheckoutResponses } from './shop-checkout.js';
import { logisticsResponses } from './logistics.js';
import { brandResponses } from './brands.js';
import { brandOperationsResponses } from './brand-operations.js';
import { riderIntegrityResponses } from './rider-integrity.js';
import { privacyResponses } from './privacy.js';
import { exportResponses } from './exports.js';
import { returnsOperationsResponses } from './returns-operations.js';
import { discoveryOperationsResponses } from './discovery-operations.js';
import { deliveryOperationsResponses } from './delivery-operations.js';
import { marketOperationsResponses } from './market-operations.js';
import { statusBoostResponses } from './status-boost.js';
import { localStatusResponses } from './local-status.js';
import { shoppingResponses } from './shopping.js';
import { plannerResponses } from './planner.js';
import { riskResponses } from './risk.js';
import { catalogueResponses } from './catalogue.js';
import { dealsResponses } from './deals.js';
import { errandResponses } from './errand.js';
import { businessResponses } from './business.js';
import { growthResponses } from './growth.js';
import { rewardsResponses } from './rewards.js';
import { usageResponses } from './usage.js';
import type { z } from 'zod';
import { operationResponses } from './operations.js';
import { coreResponses } from './responses.js';

export * from './operations.js';
export * from './responses.js';

/**
 * Success response schema for every JSON operation, by operation id. Endpoints that return files
 * or HTML (photo/evidence/document downloads, the payment return page) are listed as non-JSON.
 */
export const responses: Record<string, z.ZodType> = {
  ...operationResponses,
  ...refundResponses,
  ...regionResponses,
  ...voiceResponses,
  ...parcelResponses,
  ...rideResponses,
  ...voucherResponses,
  ...offerResponses,
  ...fleetResponses,
  ...protectionResponses,
  ...staffMfaResponses,
  ...shopCheckoutResponses,
  ...logisticsResponses,
  ...brandResponses,
  ...brandOperationsResponses,
  ...riderIntegrityResponses,
  ...privacyResponses,
  ...exportResponses,
  ...returnsOperationsResponses,
  ...discoveryOperationsResponses,
  ...deliveryOperationsResponses,
  ...marketOperationsResponses,
  ...shoppingResponses,
  ...plannerResponses,
  ...riskResponses,
  ...catalogueResponses,
  ...dealsResponses,
  ...errandResponses,
  ...businessResponses,
  ...growthResponses,
  ...rewardsResponses,
  ...usageResponses,
  ...localStatusResponses,
  ...statusBoostResponses,
  ...coreResponses,
};
export const nonJsonOperations = new Set([
  'exports.download',
  'media.servePhoto',
  'media.servePrivatePhoto',
  'shopping.receipt',
  'support.downloadEvidence',
  'support.downloadSignedEvidence',
  'verification.downloadDocument',
  'wallet.paymentReturnPage',
]);
