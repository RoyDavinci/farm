import type { Booking, Listing, Seller, Settings } from '@ahia/shared';
import { createContext, useContext } from 'react';

export type Tab =
  | 'Market'
  | 'Categories'
  | 'Bookings'
  | 'Sell'
  | 'Riders'
  | 'Drive'
  | 'Wallet'
  | 'Inbox'
  | 'Account'
  | 'Cart'
  | 'Planner'
  | 'Nearby'
  | 'Business'
  | 'Services'
  | 'BuyBring';

export interface AppState {
  me: any;
  seller: Seller | null;
  settings: Settings | null;
  busy: boolean;
  /** Runs an action with shared busy/error/notice handling, then refreshes app data. */
  run: (fn: () => Promise<unknown>, message?: string) => Promise<void>;
  refresh: () => Promise<void>;
  /** Scrolls the main page so this view sits just under the header. */
  scrollToView: (view: any) => void;
  openHistory: (booking: Booking) => void;
  openConversation: (conversationId: string) => void;
  openListing: (
    listing: Listing,
    options?: {
      variantId?: string;
      quantity?: number;
      attributionToken?: string;
      /** Ordering from a seller's quote on the buyer's request. */
      quote?: { id: string; price_kobo: number; business_name: string };
    },
  ) => void;
  /** Opens a seller's shop page (their listings, reviews and share link). */
  openSeller: (sellerId: string) => void;
  /** Opens one group buy (members, chat, joining). */
  openGroup: (groupId: string) => void;
  setTab: (tab: Tab) => void;
  /** Home, showing one category's products. */
  openCategory: (category: string) => void;
  /** Back to the previous page (and its scroll position): browser history on the web. */
  goBack: () => void;
  /** Items in the cart, for badges. */
  cartCount: number;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppContext.Provider');
  return value;
}
