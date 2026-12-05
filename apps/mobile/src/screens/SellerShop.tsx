import { VerifiedBadge } from '../BusinessTools';
import PublicSellerInfo from '../PublicSellerInfo';
import { statusLabel, type Listing } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useApp } from '../AppContext';
import { request } from '../request';
import { shareOnWhatsApp, shopMessage } from '../share';
import { SellerTrust } from '../TrustPanels';
import { Back, Button, Empty, s, SkeletonRows, useLayout } from '../ui';
import { ProductGrid } from '../DiscoveryPanel';

export default function SellerShop({ sellerId, onBack }: { sellerId: string; onBack: () => void }) {
  const { me, openListing } = useApp();
  const { columns } = useLayout();
  const [seller, setSeller] = useState<any>(null),
    [listings, setListings] = useState<Listing[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    Promise.all([
      request('get', '/sellers/{id}', { params: { id: sellerId } }),
      request('get', '/sellers/{id}/listings', { params: { id: sellerId } }),
    ])
      .then(([profile, items]) => {
        setSeller(profile);
        setListings(items);
      })
      .catch((e) => setError(e.message));
  }, [sellerId]);
  return (
    <>
      <Back onPress={onBack} />
      {error ? (
        <Empty title="Shop unavailable" text={error} />
      ) : !seller ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          <Text style={s.eyebrow}>
            {statusLabel(seller.business_type).toUpperCase()} · {seller.area.toUpperCase()},{' '}
            {seller.city.toUpperCase()}
          </Text>
          <Text style={s.heading}>{seller.business_name}</Text>
          {(seller as any).verified && <VerifiedBadge />}
          <PublicSellerInfo sellerId={sellerId} />
          <SellerTrust sellerId={sellerId} />
          <Button
            secondary
            title="Share shop on WhatsApp"
            onPress={() => void shareOnWhatsApp(shopMessage(seller))}
          />
          <Text style={s.sectionTitle}>Products from this seller</Text>
          {listings.length ? (
            <ProductGrid items={listings} columns={columns} onSelect={(l) => openListing(l)} />
          ) : (
            <Empty
              title="Nothing listed right now"
              text="Save this seller to hear about new products."
            />
          )}
          {sellerId === me.id && <Text style={s.fine}>This is how buyers see your shop.</Text>}
        </>
      )}
    </>
  );
}
