import Icon from './Icon';
import { finished, useActivityStart } from './usage';
import { money } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import VoiceSearch from './VoiceSearch';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { currentPosition } from './location';
import { request } from './request';
import { PointFields } from './RiderPicker';
import { Button, Chip, Field, s } from './ui';
import { uploadPhoto } from './api';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

const FOOD_UNITS = ['kg', 'bags', 'crates', 'baskets', 'cartons', 'pieces', 'litres', 'tubers'];
const GOODS_UNITS = ['pieces', 'pairs', 'sets', 'packs', 'boxes', 'cartons'];
async function pickRequestPhoto(source: 'camera' | 'library') {
  if (source === 'camera' && Platform.OS !== 'web') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('Allow camera access to take the photo.');
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.7,
    exif: false,
  };
  const r =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  return r.canceled ? null : r.assets[0];
}
/** "Show sellers what you mean": a photo of the item, a broken part or a screenshot. */
function RequestPhoto({
  photo,
  busy,
  onPick,
  onRemove,
}: {
  photo: { url: string; preview: string } | null;
  busy: boolean;
  onPick: (source: 'camera' | 'library') => void;
  onRemove: () => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.small}>
        Show sellers what you mean (optional): a photo of it, the old part, or a screenshot.
      </Text>
      {photo ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image source={{ uri: photo.preview }} style={styles.photo} />
          <Pressable accessibilityRole="button" onPress={onRemove}>
            <Text style={s.link}>Remove photo</Text>
          </Pressable>
        </View>
      ) : (
        <View style={s.chipWrap}>
          <Chip
            title={busy ? 'Adding photo…' : 'Take a photo'}
            active={false}
            onPress={() => !busy && onPick('camera')}
          />
          <Chip
            title="Choose from gallery"
            active={false}
            onPress={() => !busy && onPick('library')}
          />
        </View>
      )}
    </View>
  );
}
const day = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

/**
 * "Ask for anything": what (and the details that matter: brand, model, size, colour, new or
 * used), how many, budget, by when and where. Products already on Ahia show as you type, so you
 * can buy straight away; otherwise sellers who sell it are alerted (further away if nobody close
 * does) and quote, and sellers who list it during the week are alerted too.
 */
export default function RequestForm({
  initialText = '',
  initialBulk = false,
  onDone,
}: {
  initialText?: string;
  /** Opened from the Business Hub: buying in bulk for a business. */
  initialBulk?: boolean;
  onDone?: () => void;
}) {
  useActivityStart('request');
  const { busy, run, settings, setTab } = useApp();
  const categories: string[] = settings?.catalog?.categories || [];
  const [text, setText] = useState(initialText),
    [details, setDetails] = useState(''),
    [condition, setCondition] = useState<'' | 'NEW' | 'USED'>(''),
    [qty, setQty] = useState(''),
    [unit, setUnit] = useState('pieces'),
    [budget, setBudget] = useState(''),
    [neededBy, setNeededBy] = useState<string | null>(null),
    [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null),
    [area, setArea] = useState(''),
    [radius, setRadius] = useState<number | 'anywhere'>(10),
    [sent, setSent] = useState<any>(null),
    [photo, setPhoto] = useState<{ url: string; preview: string } | null>(null),
    [photoBusy, setPhotoBusy] = useState(false),
    [bulk, setBulk] = useState(initialBulk),
    [businessName, setBusinessName] = useState('');
  // No categories to pick: the search is read on the server. Food words get food units.
  const food =
    /\b(rice|beans|garri|yam|oil|tomato|pepper|eggs?|meat|beef|fish|chicken|flour|onions?|plantain|maize|corn|cassava|vegetables?|fruits?|food|crates?)\b/i.test(
      text,
    );
  const units = food ? FOOD_UNITS : GOODS_UNITS;
  useEffect(() => {
    if (!units.includes(unit)) setUnit(units[0]);
  }, [food]);
  const send = (anywhere: boolean) =>
    run(async () =>
      setSent(
        finished(
          'request',
          await request('post', '/product-requests', {
            body: {
              text: text.trim(),
              ...(details.trim() ? { details: details.trim() } : {}),
              ...(condition ? { condition } : {}),
              ...(Number(qty) > 0 ? { quantity: Number(qty), unit } : {}),
              ...(Number(budget) > 0 ? { budget_kobo: Math.round(Number(budget) * 100) } : {}),
              ...(neededBy ? { needed_by: neededBy } : {}),
              ...(point ? { latitude: point.latitude, longitude: point.longitude } : {}),
              ...(area.trim() ? { area: area.trim() } : {}),
              radius_km: radius === 'anywhere' ? 50 : radius,
              anywhere,
              ...(photo ? { photo_url: photo.url } : {}),
              ...(bulk
                ? {
                    bulk: true,
                    ...(businessName.trim() ? { business_name: businessName.trim() } : {}),
                  }
                : {}),
            } as any,
          }),
        ),
      ),
    );

  if (sent) {
    const n = sent.sellers.length;
    return (
      <View style={s.locationBox}>
        <Text style={s.bold}>{n ? 'Request sent' : 'Request posted'}</Text>
        <Text style={s.small}>
          {n
            ? `We alerted ${n} seller${n === 1 ? '' : 's'}${
                sent.reach_km == null
                  ? ' across Nigeria'
                  : area
                    ? ` within ${sent.reach_km} km of ${area}`
                    : ` within ${sent.reach_km} km`
              }. Quotes show in Account → Price alerts & requests.`
            : 'No seller has this listed yet. Your request stays open for 7 days: any seller who lists it is alerted, and we tell you as soon as it’s on Ahia.'}
        </Text>
        {sent.widened && n > 0 && (
          <Text style={s.fine}>
            Nobody close by sells it, so we looked further to find someone who can help.
          </Text>
        )}
        {sent.sellers.slice(0, 5).map((x: any) => (
          <Text key={x.label} style={s.small}>
            • {x.verified ? '✓ Verified seller' : 'Seller'} · {x.reason}
            {x.held ? ' · asked later if needed' : ''}
          </Text>
        ))}
        {sent.sellers.some((x: any) => x.held) && (
          <Text style={s.fine}>
            Verified sellers are asked first. If fewer than 3 quote within 2 hours, the others are
            asked too.
          </Text>
        )}
        <Text style={s.fine}>
          Sellers stay private until you accept a quote. Then you see who they are and can chat.
        </Text>
        {!n && (
          <View style={{ gap: 8 }}>
            {sent.reach_km != null && (
              <Button
                secondary
                title="Ask sellers across Nigeria"
                disabled={busy}
                onPress={() => void send(true)}
              />
            )}
            {featureOn(settings, 'shopping') && (
              <Button
                secondary
                title="Have a rider find and buy it"
                onPress={() => {
                  onDone?.();
                  setTab('Riders');
                }}
              />
            )}
          </View>
        )}
        <Pressable onPress={onDone}>
          <Text style={s.link}>Done</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>Ask for anything</Text>
      <Text style={s.small}>
        Can’t find it? Phones, clothes, food, car parts, furniture, baby things: tell sellers what
        you want. They quote, you choose.
      </Text>
      <View style={styles.searchBar}>
        <Icon name="search" size={20} color="#4a6858" strokeWidth={2} />
        <TextInput
          style={styles.searchInput}
          value={text}
          onChangeText={setText}
          placeholder="What do you need? e.g. iPhone 13, 50kg rice"
          placeholderTextColor="#6f8a7c"
          returnKeyType="search"
          accessibilityLabel="What do you need?"
        />
        {!!text && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => setText('')}
            style={{ padding: 4 }}
          >
            <Icon name="x" size={16} color="#4a6858" strokeWidth={2.2} />
          </Pressable>
        )}
        <VoiceSearch onText={setText} />
      </View>
      <RequestPhoto
        photo={photo}
        busy={photoBusy}
        onPick={(source) =>
          void run(async () => {
            const picked = await pickRequestPhoto(source);
            if (!picked) return;
            setPhotoBusy(true);
            try {
              const up = await uploadPhoto(picked as any, { chat: true });
              setPhoto({ url: up.url, preview: picked.uri });
            } finally {
              setPhotoBusy(false);
            }
          })
        }
        onRemove={() => setPhoto(null)}
      />
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: bulk }}
        onPress={() => setBulk(!bulk)}
        style={styles.bulk}
      >
        <View style={[styles.box, bulk && styles.boxOn]}>
          {bulk && <Icon name="check" size={14} color="#fff" />}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.bold}>Bulk order for a business</Text>
          <Text style={s.small}>
            For a shop, restaurant or event. Sellers see it’s a big order, and it stays open 14
            days.
          </Text>
        </View>
      </Pressable>
      {bulk && (
        <Field
          label="Business name (optional)"
          value={businessName}
          onChangeText={setBusinessName}
          placeholder="e.g. Mama Put Kitchen"
        />
      )}
      <Field
        label="Details (optional)"
        value={details}
        onChangeText={setDetails}
        multiline
        placeholder={
          food
            ? 'Variety, size, how fresh, brand…'
            : 'Brand, model, size, colour, storage… anything that matters'
        }
      />
      {!food && (
        <>
          <Text style={s.small}>Condition</Text>
          <View style={s.chipWrap}>
            {(
              [
                ['', 'Any'],
                ['NEW', 'New only'],
                ['USED', 'Used is fine'],
              ] as const
            ).map(([v, label]) => (
              <Chip
                key={label}
                title={label}
                active={condition === v}
                onPress={() => setCondition(v)}
              />
            ))}
          </View>
        </>
      )}
      <Field
        label="How many?"
        value={qty}
        keyboardType="decimal-pad"
        onChangeText={(v: string) => setQty(v.replace(/[^0-9.]/g, ''))}
        placeholder="e.g. 1"
      />
      <View style={s.chipWrap}>
        {units.map((u) => (
          <Chip key={u} title={u} active={unit === u} onPress={() => setUnit(u)} />
        ))}
      </View>
      <Field
        label="Budget (₦, optional)"
        value={budget}
        keyboardType="number-pad"
        onChangeText={(v: string) => setBudget(v.replace(/[^0-9]/g, ''))}
      />
      <Text style={s.small}>Needed by</Text>
      <View style={s.chipWrap}>
        {[
          ['Any time', null],
          ['Today', day(0)],
          ['Tomorrow', day(1)],
          ['This week', day(6)],
        ].map(([label, value]) => (
          <Chip
            key={String(label)}
            title={String(label)}
            active={neededBy === value}
            onPress={() => setNeededBy(value)}
          />
        ))}
      </View>
      <Text style={s.small}>Where are you? Sellers around you are asked first.</Text>
      <Button
        secondary
        title={point ? 'Location set · use my location again' : 'Use my location'}
        disabled={busy}
        onPress={() => void run(async () => setPoint(await currentPosition()))}
      />
      <PointFields title="Or pick on the map" value={point} onChange={setPoint} />
      <Field
        label="Area name (shown to sellers)"
        value={area}
        onChangeText={setArea}
        placeholder="e.g. Ikeja, Lekki, Wuse 2"
      />
      <View style={s.chipWrap}>
        {[5, 10, 20, 50].map((r) => (
          <Chip
            key={r}
            title={`Within ${r} km`}
            active={radius === r}
            onPress={() => setRadius(r)}
          />
        ))}
        <Chip
          title="Anywhere in Nigeria"
          active={radius === 'anywhere'}
          onPress={() => setRadius('anywhere')}
        />
      </View>
      <Text style={s.fine}>
        If nobody close sells it, we look further so your request still reaches someone.
      </Text>
      <Button
        title="Send to sellers"
        disabled={busy || text.trim().length < 2 || (!point && radius !== 'anywhere')}
        onPress={() => void send(radius === 'anywhere')}
      />
      {text.trim().length < 2 ? (
        <Text style={s.fine}>Say what you need to send the request.</Text>
      ) : (
        !point &&
        radius !== 'anywhere' && (
          <Text style={s.fine}>Set your location, or choose “Anywhere in Nigeria”.</Text>
        )
      )}
      {Number(budget) > 0 && Number(qty) > 1 && (
        <Text style={s.fine}>
          About {money(Math.round((Number(budget) * 100) / Number(qty)))} per{' '}
          {unit.replace(/(es|s)$/, '')}.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: '#1a7f37',
    backgroundColor: '#fff',
  },
  searchInput: { flex: 1, fontSize: 16, color: '#10251a', paddingVertical: 10 },
  photo: { width: 72, height: 72, borderRadius: 10, backgroundColor: '#eef6f1' },
  bulk: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#d9ebe2',
    backgroundColor: '#fff',
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: '#1a7f37' },
});
