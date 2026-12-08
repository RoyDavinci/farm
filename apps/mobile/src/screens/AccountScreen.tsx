import { MembershipCard, MyTeams } from './BusinessHubScreen';
import DiscoveryPreferencesPanel from '../DiscoveryPreferencesPanel';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import AccountPanel from '../AccountPanel';
import { DealsInbox } from '../Deals';
import { saveToken } from '../api';
import { useApp } from '../AppContext';
import { languages, useI18n } from '../i18n';
import { setLowData, useLowData } from '../dataSaver';
import { unregisterPush } from '../push';
import { request } from '../request';
import { Button, Chip, s } from '../ui';
import { AhiaIdCard, InviteCard } from '../Rewards';
import { FingerprintSignInToggle } from '../TransactionPin';
import { openFeedback, setUsageSharing, usageSharing } from '../usage';

export default function AccountScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const { me, settings, busy, run, refresh, openListing } = useApp();
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <Text style={s.heading}>{t('account.heading')}</Text>
      <View style={{ gap: 16, marginBottom: 4 }}>
        <AhiaIdCard />
        <InviteCard />
        <MembershipCard />
      </View>
      <MyTeams />
      <View style={s.orderCard}>
        <Text style={s.sectionTitle}>{t('account.language')}</Text>
        <View style={s.chipWrap}>
          {languages.map((l) => (
            <Chip
              key={l.code}
              title={l.label}
              active={language === l.code}
              onPress={() => setLanguage(l.code)}
            />
          ))}
        </View>
      </View>
      <LowDataCard />
      <ImproveCard />
      <DealsInbox
        onOpenListing={(id, quote) =>
          void run(async () =>
            openListing((await request('get', '/listings/{id}', { params: { id } })) as any, {
              quote,
            }),
          )
        }
      />
      <DiscoveryPreferencesPanel />
      <AccountPanel user={me} onUpdate={refresh} />
      <FingerprintSignInToggle />
      <View style={s.orderCard}>
        <Text style={s.sectionTitle}>{me.name}</Text>
        {!!me.email && <Text style={s.body}>{me.email}</Text>}
        <Text style={s.body}>{me.phone}</Text>
        <Text style={s.fine}>
          Your account can buy and sell. Seller approval is managed separately.
        </Text>
      </View>
      <View style={s.orderCard}>
        <Text style={s.bold}>Ahia</Text>
        <Text style={s.body}>
          A marketplace connecting buyers, sellers and riders across Nigeria.
        </Text>
        <Text style={s.small}>
          Reservations: {settings?.reservation_hours || 168} hours · Stock updates: immediate
        </Text>
      </View>
      <Button
        secondary
        title={t('account.signOut')}
        disabled={busy}
        onPress={() =>
          void run(async () => {
            await unregisterPush();
            await request('post', '/auth/logout');
            await saveToken('');
            onSignedOut();
          }, '')
        }
      />
    </>
  );
}

/** Low-data mode switch (see dataSaver.ts). */
function LowDataCard() {
  const on = useLowData();
  return (
    <View style={s.orderCard}>
      <Text style={s.sectionTitle}>Data saver</Text>
      <Text style={s.small}>
        Uses less mobile data: small photos only (tap a photo to load it in full), and nothing is
        loaded ahead of time.
      </Text>
      <View style={s.chipWrap}>
        <Chip title="Normal" active={!on} onPress={() => setLowData(false)} />
        <Chip title="Save data" active={on} onPress={() => setLowData(true)} />
      </View>
    </View>
  );
}

/** Send feedback, and the switch for anonymous usage counts (see usage.ts). */
function ImproveCard() {
  const [sharing, setSharing] = useState(true);
  useEffect(() => {
    void usageSharing().then(setSharing);
  }, []);
  const choose = (on: boolean) => {
    setSharing(on);
    void setUsageSharing(on);
  };
  return (
    <View style={s.orderCard}>
      <Text style={s.sectionTitle}>Help us improve Ahia</Text>
      <Text style={s.small}>
        Tell us what’s confusing, what’s missing or what you like. We read every message.
      </Text>
      <Button title="Send Feedback" onPress={() => openFeedback('Account')} />
      <Text style={[s.small, { marginTop: 6 }]}>
        Share usage counts: which screens and services you open, and whether you finish things like
        checkout. Never what you type, where you are or what you buy.
      </Text>
      <View style={s.chipWrap}>
        <Chip title="Share" active={sharing} onPress={() => choose(true)} />
        <Chip title="Don’t share" active={!sharing} onPress={() => choose(false)} />
      </View>
    </View>
  );
}
