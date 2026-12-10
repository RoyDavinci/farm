import { Linking, Platform, Share } from 'react-native';
import { shopPath } from './routes';

export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || 'http://localhost:8095').replace(
  /\/$/,
  '',
);

/** A seller's own shop address, e.g. https://app.ahiamarketplace.com/shop/kelechi-store-<id>. */
export const shopLink = (sellerId: string, name?: string) =>
  `${WEB_URL}${shopPath(sellerId, name)}`;

/** Extracts a seller id from a shared link: …/shop/name-ID, …/?seller=ID or ahia://seller/ID. */
export function sellerFromUrl(url: string | null | undefined) {
  if (!url) return null;
  const shop =
    /\/shop\/(?:[^/?#]*-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
      url,
    );
  if (shop) return shop[1];
  const query = /[?&]seller=([A-Za-z0-9-]{8,64})/.exec(url);
  if (query) return decodeURIComponent(query[1]);
  const path = /seller\/([A-Za-z0-9-]{8,64})/.exec(url);
  return path ? path[1] : null;
}

/** Opens WhatsApp with a ready-to-send message, falling back to the system share sheet. */
export async function shareOnWhatsApp(text: string) {
  const app = `whatsapp://send?text=${encodeURIComponent(text)}`;
  const web = `https://wa.me/?text=${encodeURIComponent(text)}`;
  try {
    if (Platform.OS !== 'web' && (await Linking.canOpenURL(app))) return await Linking.openURL(app);
    if (Platform.OS === 'web') return void window.open(web, '_blank', 'noopener');
    await Linking.openURL(web);
  } catch {
    await Share.share({ message: text });
  }
}

export function shopMessage(seller: {
  user_id: string;
  business_name: string;
  area: string;
  city: string;
}) {
  return `Shop ${seller.business_name} in ${seller.area}, ${seller.city}. See everything I sell on Ahia: ${shopLink(seller.user_id, seller.business_name)}`;
}

/** Copies text (web) or opens the share sheet, which has Copy (phones). */
export async function copyOrShare(text: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return 'copied' as const;
  }
  await Share.share({ message: text });
  return 'shared' as const;
}
