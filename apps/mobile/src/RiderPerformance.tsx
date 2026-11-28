import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { Badge, Button, Field, s } from './ui';

const STEP: Record<string, string> = {
  WARNING: 'Warning',
  FINAL_WARNING: 'Final warning',
  SUSPENSION: 'Suspension',
};
const FAULT: Record<string, string> = {
  RIDER_AT_FAULT: 'your fault',
  CUSTOMER_AT_FAULT: 'customer’s fault',
  TECHNICAL: 'technical problem',
  EMERGENCY: 'emergency',
  UNSAFE_LOCATION: 'unsafe location',
  OTHER: 'other cause',
};

/** Drive screen: rates, ratings, earnings by day/week/month, cases and appeals. */
export default function RiderPerformance() {
  const { busy, run } = useApp();
  const [data, setData] = useState<any>(null),
    [open, setOpen] = useState(false),
    [appeal, setAppeal] = useState<Record<string, string>>({});
  const load = useCallback(
    () =>
      request('get', '/drivers/me/performance')
        .then(setData)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (!data) return null;
  const pct = (n: number | null) => (n == null ? '—' : `${n}%`);
  const max = Math.max(1, ...data.earnings.daily.map((d: any) => d.kobo));
  return (
    <View style={s.orderCard}>
      <Pressable onPress={() => setOpen(!open)}>
        <View style={s.rowBetween}>
          <Text style={s.cardTitle}>Your performance</Text>
          <Text style={s.link}>{open ? 'Hide' : 'Show'}</Text>
        </View>
      </Pressable>
      {data.suspended_until && (
        <View style={s.locationBox}>
          <Text style={s.bold}>
            Suspended until {new Date(data.suspended_until).toLocaleString()}
          </Text>
          {data.suspension_reason && <Text style={s.small}>{data.suspension_reason}</Text>}
        </View>
      )}
      <Text style={s.small}>
        Today {money(data.earnings.today_kobo)} · This week {money(data.earnings.week_kobo)} · 30
        days {money(data.earnings.month_kobo)}
      </Text>
      {open && (
        <>
          <Text style={s.small}>
            Can withdraw {money(data.earnings.withdrawable_kobo)}
            {data.earnings.pending_kobo
              ? ` · ${money(data.earnings.pending_kobo)} held for rides in progress`
              : ''}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 60 }}>
            {data.earnings.daily.map((d: any) => (
              <View
                key={d.day}
                accessibilityLabel={`${d.day}: ${money(d.kobo)}`}
                style={{
                  flex: 1,
                  height: Math.max(3, (d.kobo / max) * 56),
                  backgroundColor: '#2f7d55',
                  borderRadius: 3,
                }}
              />
            ))}
          </View>
          <Text style={s.fine}>Earnings, last 14 days</Text>
          <View style={s.rowBetween}>
            <Text style={s.small}>Acceptance {pct(data.rates.acceptance_pct)}</Text>
            <Text style={s.small}>Completion {pct(data.rates.completion_pct)}</Text>
            <Text style={s.small}>Cancelled {pct(data.rates.cancellation_pct)}</Text>
          </View>
          <Text style={s.small}>
            {data.rating.count
              ? `Rating ★ ${data.rating.overall} · punctuality ${data.rating.punctuality} (${data.rating.count} reviews)`
              : 'No ratings yet'}{' '}
            · {data.jobs.completed} jobs done
          </Text>
          <Text style={s.fine}>
            Cancelling after you accept is reviewed by our team. Only cases they find were your
            fault count, within {data.policy.window_days} days: first a warning, then a final
            warning, then a {data.policy.suspension_hours}-hour suspension. Emergencies and
            customers who don’t show never count.
          </Text>
          {data.strikes.map((c: any) => (
            <View key={c.id} style={s.locationBox}>
              <View style={s.rowBetween}>
                <Text style={s.bold}>
                  {c.job_kind} · {new Date(c.created_at).toLocaleDateString()}
                </Text>
                <Badge status={c.step || c.status} />
              </View>
              <Text style={s.small}>
                {c.status === 'PENDING_REVIEW'
                  ? 'Waiting for review'
                  : c.status === 'DISMISSED'
                    ? `Doesn’t count (${FAULT[c.fault]})`
                    : `${STEP[c.step] || 'Counted'}: ${c.note || ''}`}
              </Text>
              {c.appeal_status !== 'NONE' && (
                <Text style={s.fine}>
                  Appeal {c.appeal_status.toLowerCase()}
                  {c.appeal_note ? `: ${c.appeal_note}` : ''}
                </Text>
              )}
              {c.status === 'CONFIRMED' && c.appeal_status === 'NONE' && (
                <>
                  <Field
                    label="Appeal: tell us what happened"
                    value={appeal[c.id] || ''}
                    onChangeText={(v: string) => setAppeal({ ...appeal, [c.id]: v })}
                    multiline
                  />
                  <Button
                    secondary
                    title="Send appeal"
                    disabled={busy || (appeal[c.id] || '').trim().length < 20}
                    onPress={() =>
                      void run(async () => {
                        await request('post', '/drivers/me/cases/{id}/appeal', {
                          params: { id: c.id },
                          body: { text: appeal[c.id].trim() },
                        });
                        await load();
                      }, 'Appeal sent. Our team will review it.')
                    }
                  />
                </>
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
