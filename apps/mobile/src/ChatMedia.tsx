import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { uploadPhoto, uploadStatusVideo } from './api';
import { useLowData } from './dataSaver';
import Icon from './Icon';
import StatusVideo from './StatusVideo';
import { request } from './request';

/**
 * Photos and videos in chat: the buyer can ask to see the product, and either side can send a
 * photo or a short video (up to 30 seconds). Everything is stored privately and opens through
 * short-lived links; the server strips location data from photos and videos.
 */
type Asset = ImagePicker.ImagePickerAsset;
async function pick(kind: 'photo' | 'video', source: 'camera' | 'library') {
  const options: ImagePicker.ImagePickerOptions = {
    // The gallery offers photos and videos; the camera takes what was asked for.
    mediaTypes:
      source === 'library' ? ['images', 'videos'] : [kind === 'photo' ? 'images' : 'videos'],
    quality: kind === 'photo' ? 0.7 : 0.6,
    videoMaxDuration: 30,
    exif: false,
  };
  if (source === 'camera' && Platform.OS !== 'web') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted)
      throw new Error(`Allow camera access to ${kind === 'photo' ? 'take the photo' : 'record'}.`);
  }
  const r =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (r.canceled) return null;
  return r.assets[0] as Asset;
}

/** Sends a photo or video into the chat. Returns false if the person cancelled. */
export async function sendChatMedia(
  conversationId: string,
  kind: 'photo' | 'video',
  source: 'camera' | 'library',
  onProgress: (text: string) => void,
) {
  const asset = await pick(kind, source);
  if (!asset) return false;
  const video = asset.type ? asset.type === 'video' : kind === 'video';
  if (video) {
    if ((asset.fileSize || 0) > 20 * 1024 * 1024) throw new Error('Choose a video under 20 MB.');
    if ((asset.duration || 0) > 30500) throw new Error('Keep the video to 30 seconds.');
  }
  onProgress(video ? 'Sending your video…' : 'Sending your photo…');
  try {
    const { url } = video
      ? await uploadStatusVideo(asset as any, { chat: true })
      : await uploadPhoto(asset as any, { chat: true });
    await request('post', '/conversations/{id}/messages', {
      params: { id: conversationId },
      body: { media_url: url, captured_live: source === 'camera' },
    });
  } finally {
    onProgress('');
  }
  return true;
}

/** The buttons under the message box: ask (buyers), take a photo, record a video, gallery. */
export function ChatMediaBar({
  conversationId,
  isBuyer,
  disabled,
  onDone,
  onError,
}: {
  conversationId: string;
  isBuyer: boolean;
  disabled?: boolean;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const [working, setWorking] = useState('');
  const go = (fn: () => Promise<unknown>) => {
    onError('');
    void fn()
      .then(onDone)
      .catch((e: Error) => onError(e.message));
  };
  const busy = disabled || !!working;
  const chip = (icon: any, label: string, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.chip, busy && { opacity: 0.5 }]}
    >
      <Icon name={icon} size={16} />
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        {isBuyer &&
          chip('image', 'Ask for a photo', () =>
            go(() =>
              request('post', '/conversations/{id}/messages', {
                params: { id: conversationId },
                body: { request: 'photo' },
              }),
            ),
          )}
        {isBuyer &&
          chip('video', 'Ask for a video', () =>
            go(() =>
              request('post', '/conversations/{id}/messages', {
                params: { id: conversationId },
                body: { request: 'video' },
              }),
            ),
          )}
        {chip('camera', 'Take photo', () =>
          go(() => sendChatMedia(conversationId, 'photo', 'camera', setWorking)),
        )}
        {chip('video', 'Record video', () =>
          go(() => sendChatMedia(conversationId, 'video', 'camera', setWorking)),
        )}
        {chip('image', 'From gallery', () =>
          go(() => sendChatMedia(conversationId, 'photo', 'library', setWorking)),
        )}
      </View>
      {!!working && <Text style={styles.small}>{working}</Text>}
    </View>
  );
}

/** A photo or video (or a request for one) inside a message bubble. */
export function ChatMediaMessage({
  message: m,
  mine,
  conversationId,
  onSent,
  onError,
}: {
  message: any;
  mine: boolean;
  conversationId: string;
  onSent: () => void;
  onError: (message: string) => void;
}) {
  const low = useLowData();
  const [show, setShow] = useState(false),
    [working, setWorking] = useState(''),
    [reported, setReported] = useState(false);
  if (m.kind === 'media_request') {
    const video = /video/i.test(m.body);
    return (
      <View style={{ gap: 6 }}>
        <View style={styles.row}>
          <Icon name={video ? 'video' : 'image'} size={16} />
          <Text style={styles.request}>{m.body}</Text>
        </View>
        {!mine && (
          <Pressable
            accessibilityRole="button"
            disabled={!!working}
            onPress={() =>
              void sendChatMedia(conversationId, video ? 'video' : 'photo', 'camera', setWorking)
                .then((sent) => sent && onSent())
                .catch((e: Error) => onError(e.message))
            }
            style={styles.answer}
          >
            <Icon name={video ? 'video' : 'camera'} size={16} color="#fff" />
            <Text style={styles.answerText}>
              {working || (video ? 'Record a video now' : 'Take a photo now')}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }
  if (m.kind !== 'media') return null;
  if (m.media_removed_at || !m.media_url)
    return <Text style={styles.small}>Photo or video removed after 90 days.</Text>;
  const video = m.media_type === 'VIDEO';
  // Videos never play by themselves, and in low-data mode photos wait for a tap too.
  const loadNow = show || (!video && !low);
  return (
    <View style={{ gap: 4 }}>
      {loadNow ? (
        video ? (
          <StatusVideo uri={m.media_url} />
        ) : (
          <Image
            source={{ uri: m.media_url }}
            style={styles.photo}
            resizeMode="cover"
            accessibilityLabel="Photo in chat"
          />
        )
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => setShow(true)}
          style={styles.placeholder}
        >
          {!!m.thumbnail_url && !low && (
            <Image source={{ uri: m.thumbnail_url }} style={StyleSheet.absoluteFill} />
          )}
          <View style={styles.play}>
            <Icon name={video ? 'video' : 'image'} size={18} color="#fff" />
            <Text style={styles.playText}>{video ? 'Tap to play video' : 'Tap to load photo'}</Text>
          </View>
        </Pressable>
      )}
      <Text style={[styles.tag, m.captured_live ? styles.live : styles.gallery]}>
        {m.captured_live ? '● Taken just now in Ahia' : 'From gallery'}
      </Text>
      {!mine && !reported && (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            void request('post', '/reports', {
              body: {
                subject_type: 'message',
                subject_id: m.id,
                reason: `Reported ${video ? 'video' : 'photo'} in chat`,
              },
            })
              .then(() => setReported(true))
              .catch((e: Error) => onError(e.message))
          }
        >
          <Text style={styles.report}>Report this {video ? 'video' : 'photo'}</Text>
        </Pressable>
      )}
      {reported && <Text style={styles.small}>Reported. Support will take a look.</Text>}
    </View>
  );
}

/** The chat photos/videos kept with an order, for the order page. */
export function OrderChatMedia({ media }: { media?: any[] | null }) {
  if (!media?.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontWeight: '700', color: '#123d2a' }}>
        What the seller showed you in chat
      </Text>
      <Text style={styles.small}>Kept with this order in case anything doesn’t match.</Text>
      <View style={styles.row}>
        {media.map((m) => (
          <View key={m.id} style={{ gap: 2 }}>
            {m.thumbnail_url ? (
              <Image source={{ uri: m.thumbnail_url }} style={styles.thumb} />
            ) : (
              <View style={[styles.thumb, { alignItems: 'center', justifyContent: 'center' }]}>
                <Icon name={m.media_type === 'VIDEO' ? 'video' : 'image'} size={18} />
              </View>
            )}
            <Text style={styles.tiny}>{m.captured_live ? 'Taken live' : 'Gallery'}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#cfe6d9',
    backgroundColor: '#f4faf6',
  },
  chipText: { fontSize: 13, color: '#123d2a', fontWeight: '600' },
  small: { fontSize: 12, color: '#5b6b63' },
  tiny: { fontSize: 10, color: '#5b6b63' },
  request: { fontSize: 15, color: '#123d2a', fontWeight: '600', flexShrink: 1 },
  answer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#1a7a4c',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  answerText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  photo: { width: 220, height: 220, borderRadius: 10, backgroundColor: '#e3efe8' },
  placeholder: {
    width: 220,
    height: 160,
    borderRadius: 10,
    backgroundColor: '#0e3220',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  play: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  playText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  tag: { fontSize: 11, fontWeight: '700' },
  live: { color: '#1a7a4c' },
  gallery: { color: '#8a6d1f' },
  report: { fontSize: 12, color: '#a33', textDecorationLine: 'underline' },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: '#e3efe8' },
});
