import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { Badge, Button, Chip, Field, s } from './ui';

type Mine = Awaited<ReturnType<typeof loadMine>>;
const loadMine = () => request('get', '/fleets/mine');
type RiderView = Awaited<ReturnType<typeof loadRider>>;
const loadRider = () => request('get', '/me/fleet');

const ago = (iso: string | null) => {
  if (!iso) return 'not seen yet';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 2
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.round(m / 60)} h ago`
        : `${Math.round(m / 1440)} d ago`;
};

/**
 * Business hub → Fleet: register a delivery company, then manage its riders. Riders keep their
 * own verified accounts and join with consent (an invitation they accept, or a request with the
 * fleet code that the company approves). Jobs still go straight to each rider's phone.
 */
export function FleetOwnerPanel() {
  const { busy, run } = useApp();
  const [data, setData] = useState<Mine | null>(null);
  const [open, setOpen] = useState(false);
  const reload = useCallback(() => {
    void loadMine()
      .then(setData)
      .catch(() => setData(null));
  }, []);
  useEffect(reload, [reload]);
  if (!data) return null;
  const f = data.fleet;

  if (!f)
    return (
      <View style={s.orderCard}>
        <Text style={s.cardTitle}>🛵 Run a delivery company?</Text>
        <Text style={s.small}>
          Register your fleet, bring your riders onto Ahia and see their jobs and earnings in one
          place. Each rider still verifies their own licence and ID.
        </Text>
        {open ? (
          <RegisterFleet
            onDone={() => {
              setOpen(false);
              reload();
            }}
          />
        ) : (
          <Button secondary title="Register your fleet" onPress={() => setOpen(true)} />
        )}
      </View>
    );

  const riders = data.members.filter((m) => ['ACTIVE', 'PAUSED'].includes(m.status));
  const asked = data.members.filter((m) => m.status === 'APPLIED');
  const invited = data.members.filter((m) => m.status === 'INVITED');
  const act = (id: string, action: 'pause' | 'resume' | 'remove', done: string, reason?: string) =>
    void run(async () => {
      await request('post', '/fleet-members/{id}/manage', {
        params: { id },
        body: { action, ...(reason ? { reason } : {}) },
      });
      reload();
    }, done);
  const answer = (id: string, action: 'accept' | 'decline', done: string) =>
    void run(async () => {
      await request('post', '/fleet-members/{id}/respond', { params: { id }, body: { action } });
      reload();
    }, done);

  return (
    <View style={s.orderCard}>
      <View style={s.rowBetween}>
        <Text style={[s.cardTitle, { flex: 1 }]}>🛵 {f.name}</Text>
        <Badge status={f.status} />
      </View>
      {f.status === 'PENDING' && (
        <Text style={s.small}>
          Ahia is checking your company. You can invite riders once it’s approved.
        </Text>
      )}
      {f.status !== 'APPROVED' && f.status !== 'PENDING' && !!f.review_note && (
        <Text style={s.small}>{f.review_note}</Text>
      )}
      {f.status === 'APPROVED' && (
        <>
          <View style={s.locationBox}>
            <Text style={s.bold}>Fleet code: {f.code}</Text>
            <Text style={s.small}>
              Riders enter this code in Drive → Your fleet to ask to join. You approve each one.
            </Text>
            <Button
              secondary
              title="Share the code"
              onPress={() =>
                void Share.share({
                  message: `Join ${f.name} on Ahia: open Ahia → Drive → Your fleet and enter the code ${f.code}.`,
                })
              }
            />
          </View>
          {data.totals && (
            <View style={styles.stats}>
              <Stat label="Riders" value={String(data.totals.riders)} />
              <Stat label="Online now" value={String(data.totals.online)} />
              <Stat label="Jobs (30 days)" value={String(data.totals.jobs_30d)} />
              <Stat label="Fares (30 days)" value={money(data.totals.fares_30d_kobo)} />
            </View>
          )}
          <PayoutChoice
            mode={f.payout_mode}
            commission={f.commission_bps}
            onChange={(payout_mode) =>
              void run(
                async () => {
                  await request('patch', '/fleets/mine', { body: { payout_mode } });
                  reload();
                },
                payout_mode === 'COMPANY'
                  ? 'Your riders’ earnings now come to your account.'
                  : 'Each rider is now paid directly.',
              )
            }
          />
          <InviteRider onInvited={reload} />
        </>
      )}

      {!!asked.length && (
        <View style={{ gap: 10 }}>
          <Text style={s.bold}>Asking to join</Text>
          {asked.map((m) => (
            <View key={m.id} style={s.locationBox}>
              <Text style={s.bold}>{m.name}</Text>
              <Text style={s.small}>
                {[m.vehicle_type, m.plate_number?.toUpperCase(), m.city]
                  .filter(Boolean)
                  .join(' · ')}
                {m.rider_status !== 'APPROVED' ? ' · not yet verified by Ahia' : ''}
              </Text>
              <Button
                title="Approve"
                disabled={busy}
                onPress={() => answer(m.id, 'accept', `${m.name} joined your fleet.`)}
              />
              <Button
                secondary
                title="Decline"
                disabled={busy}
                onPress={() => answer(m.id, 'decline', 'Request declined.')}
              />
            </View>
          ))}
        </View>
      )}

      {!!riders.length && (
        <View style={{ gap: 10 }}>
          <Text style={s.bold}>Your riders</Text>
          {riders.map((m) => (
            <View key={m.id} style={s.locationBox}>
              <View style={s.rowBetween}>
                <Text style={[s.bold, { flex: 1 }]}>
                  {m.online && m.status === 'ACTIVE' ? '🟢 ' : '⚪ '}
                  {m.name}
                </Text>
                {m.status === 'PAUSED' && <Text style={styles.offDuty}>Off duty</Text>}
              </View>
              <Text style={s.small}>
                {[m.vehicle_type, m.plate_number?.toUpperCase(), m.city]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={s.small}>
                {m.busy ? 'On a job now · ' : ''}
                {m.online ? 'Online' : `Last seen ${ago(m.last_seen)}`} · {m.jobs_30d} jobs,{' '}
                {money(m.fares_30d_kobo)} in fares (30 days)
                {m.strikes_30d
                  ? ` · ⚠️ ${m.strikes_30d} cancellation${m.strikes_30d === 1 ? '' : 's'}`
                  : ''}
              </Text>
              {m.rider_status !== 'APPROVED' && (
                <Text style={s.small}>Waiting for Ahia to verify this rider’s documents.</Text>
              )}
              <View style={styles.row}>
                {m.status === 'ACTIVE' ? (
                  <Chip
                    title="Take off duty"
                    active={false}
                    onPress={() => act(m.id, 'pause', `${m.name} is off duty.`)}
                  />
                ) : (
                  <Chip
                    title="Back on duty"
                    active={false}
                    onPress={() => act(m.id, 'resume', `${m.name} is back on duty.`)}
                  />
                )}
                <Chip
                  title="Remove"
                  active={false}
                  onPress={() => act(m.id, 'remove', `${m.name} was removed from your fleet.`)}
                />
              </View>
            </View>
          ))}
        </View>
      )}

      {!!invited.length && (
        <View style={{ gap: 8 }}>
          <Text style={s.bold}>Invited, waiting for an answer</Text>
          {invited.map((m) => (
            <View key={m.id} style={s.rowBetween}>
              <Text style={[s.small, { flex: 1 }]}>{m.name}</Text>
              <Chip
                title="Cancel invite"
                active={false}
                onPress={() => act(m.id, 'remove', 'Invitation cancelled.')}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={s.small}>{label}</Text>
    </View>
  );
}

function PayoutChoice({
  mode,
  commission,
  onChange,
}: {
  mode: 'RIDER' | 'COMPANY';
  commission: number | null;
  onChange: (m: 'RIDER' | 'COMPANY') => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.bold}>Who gets paid for jobs</Text>
      <View style={styles.row}>
        <Chip title="Each rider" active={mode === 'RIDER'} onPress={() => onChange('RIDER')} />
        <Chip title="The company" active={mode === 'COMPANY'} onPress={() => onChange('COMPANY')} />
      </View>
      <Text style={s.small}>
        {mode === 'COMPANY'
          ? 'Your riders’ earnings come to your Ahia account, and you pay them. Withdraw in Wallet.'
          : 'Each rider is paid into their own Ahia account. You see their jobs and fares here.'}
        {commission != null ? ` Ahia’s commission for your fleet: ${commission / 100}%.` : ''}
      </Text>
    </View>
  );
}

function InviteRider({ onInvited }: { onInvited: () => void }) {
  const { busy, run } = useApp();
  const [contact, setContact] = useState('');
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.bold}>Invite a rider</Text>
      <Text style={s.small}>
        They need to register as a rider in Ahia first (Drive → Become a rider). They’ll get your
        invitation and can accept or decline.
      </Text>
      <TextInput
        accessibilityLabel="Rider’s phone number, email or Ahia ID"
        placeholder="Phone, email or Ahia ID (AH-…)"
        value={contact}
        onChangeText={setContact}
        autoCapitalize="none"
        style={s.input}
      />
      <Button
        secondary
        title="Send invitation"
        disabled={busy || contact.trim().length < 5}
        onPress={() =>
          void run(async () => {
            const r = await request('post', '/fleets/mine/invite', {
              body: { contact: contact.trim() },
            });
            setContact('');
            onInvited();
            return r;
          }, 'Invitation sent. They’ll see it in Drive.')
        }
      />
    </View>
  );
}

function RegisterFleet({ onDone }: { onDone: () => void }) {
  const { busy, run } = useApp();
  const [form, setForm] = useState({
    name: '',
    cac_number: '',
    contact_name: '',
    contact_phone: '',
    states: '',
    vehicle_types: [] as string[],
    payout_mode: 'RIDER' as 'RIDER' | 'COMPANY',
  });
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const vehicles = ['motorcycle', 'tricycle', 'car', 'van', 'truck'];
  return (
    <View style={{ gap: 12 }}>
      <Field label="Company name" value={form.name} onChangeText={set('name')} />
      <Field
        label="CAC registration number"
        value={form.cac_number}
        onChangeText={set('cac_number')}
      />
      <Field label="Contact person" value={form.contact_name} onChangeText={set('contact_name')} />
      <Field
        label="Contact phone"
        value={form.contact_phone}
        onChangeText={set('contact_phone')}
        keyboardType="phone-pad"
      />
      <Field
        label="States you cover"
        placeholder="e.g. Lagos, Ogun"
        value={form.states}
        onChangeText={set('states')}
      />
      <Text style={s.label}>Vehicles</Text>
      <View style={styles.row}>
        {vehicles.map((v) => (
          <Chip
            key={v}
            title={v}
            active={form.vehicle_types.includes(v)}
            onPress={() =>
              setForm({
                ...form,
                vehicle_types: form.vehicle_types.includes(v)
                  ? form.vehicle_types.filter((x) => x !== v)
                  : [...form.vehicle_types, v],
              })
            }
          />
        ))}
      </View>
      <PayoutChoice
        mode={form.payout_mode}
        commission={null}
        onChange={(payout_mode) => setForm({ ...form, payout_mode })}
      />
      <Button
        title="Send for review"
        disabled={busy}
        onPress={() =>
          void run(async () => {
            await request('post', '/fleets', {
              body: {
                ...form,
                states: form.states
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              },
            });
            onDone();
          }, 'Sent. Ahia will check your company and let you know.')
        }
      />
    </View>
  );
}

/** Drive → Your fleet: the rider's company, invitations to accept, or joining with a code. */
export function RiderFleetPanel() {
  const { busy, run } = useApp();
  const [data, setData] = useState<RiderView | null>(null);
  const [code, setCode] = useState('');
  const reload = useCallback(() => {
    void loadRider()
      .then(setData)
      .catch(() => setData(null));
  }, []);
  useEffect(reload, [reload]);
  if (!data) return null;
  const answer = (id: string, action: 'accept' | 'decline', done: string) =>
    void run(async () => {
      await request('post', '/fleet-members/{id}/respond', { params: { id }, body: { action } });
      reload();
    }, done);
  return (
    <View style={s.orderCard}>
      <Text style={s.cardTitle}>🏢 Your fleet</Text>
      {data.current ? (
        <>
          <Text style={s.body}>
            You ride with <Text style={s.bold}>{data.current.fleet}</Text>
            {data.current.status === 'PAUSED' ? ' (they’ve taken you off duty)' : ''}.
          </Text>
          <Text style={s.small}>
            {data.current.payout_mode === 'COMPANY'
              ? `${data.current.fleet} receives the earnings for your jobs and pays you.`
              : 'Your earnings come straight to your own Ahia account.'}
            {data.current.contact_phone ? ` Company contact: ${data.current.contact_phone}.` : ''}
          </Text>
          <Button
            secondary
            title="Leave this fleet"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await request('post', '/me/fleet/leave', { body: {} });
                reload();
              }, 'You left the fleet. You’re now an independent rider.')
            }
          />
        </>
      ) : (
        <Text style={s.small}>
          Riding for a delivery company? Join its fleet so it can see your jobs. You keep your own
          rider account and can leave any time.
        </Text>
      )}
      {data.invitations.map((i) => (
        <View key={i.id} style={s.locationBox}>
          <Text style={s.bold}>{i.fleet} invited you to join</Text>
          <Text style={s.small}>
            {i.payout_mode === 'COMPANY'
              ? 'They’re paid for your jobs and pay you.'
              : 'You’d still be paid directly.'}{' '}
            They’ll see your jobs, fares and when you’re online, and can take you off duty.
          </Text>
          <Button
            title="Accept"
            disabled={busy}
            onPress={() => answer(i.id, 'accept', `You joined ${i.fleet}.`)}
          />
          <Button
            secondary
            title="Decline"
            disabled={busy}
            onPress={() => answer(i.id, 'decline', 'Invitation declined.')}
          />
        </View>
      ))}
      {data.requests.map((r) => (
        <Text key={r.id} style={s.small}>
          Waiting for {r.fleet} to approve your request.
        </Text>
      ))}
      {!data.current && (
        <View style={{ gap: 8 }}>
          <TextInput
            accessibilityLabel="Fleet code"
            placeholder="Fleet code, e.g. FL-4K2Q9Z"
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            style={s.input}
          />
          <Button
            secondary
            title="Ask to join"
            disabled={busy || code.trim().length < 4}
            onPress={() =>
              void run(async () => {
                const r = await request('post', '/fleets/join', { body: { code: code.trim() } });
                setCode('');
                reload();
                return r;
              }, 'Request sent. The company will approve it.')
            }
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: {
    flexGrow: 1,
    minWidth: 130,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f3faf6',
    gap: 2,
  },
  statValue: { fontSize: 18, fontWeight: '800', color: '#1f754a' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  offDuty: { fontSize: 11, fontWeight: '700', color: '#9b553c' },
});
