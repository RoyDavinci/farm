import type { Booking } from '@ahia/shared';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { uploadStatusVideo } from './api';
import { useApp } from './AppContext';
import { request } from './request';
import StatusVideo from './StatusVideo';
import { Button } from './ui';

/**
 * "Show me before I pay": the buyer asks for a short video of their actual goods; the seller
 * records one from the order; the buyer watches it here before paying. Also shows any
 * regulars' discount and the pay-by-Sunday arrangement on the order.
 */
export default function ShowMeFirst({
  booking,
  isSeller,
}: {
  booking: Booking;
  isSeller: boolean;
}) {
  const b = booking as any;
  const { busy, run } = useApp();
  const [working, setWorking] = useState('');
  const open = ['REQUESTED', 'ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status);
  const record = async (source: 'camera' | 'library') => {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['videos'],
      videoMaxDuration: 30,
      quality: 0.7,
    };
    if (source === 'camera') {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) throw new Error('Allow camera access to record the video.');
    }
    const r =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (r.canceled) return;
    const asset = r.assets[0];
    if ((asset.fileSize || 0) > 20 * 1024 * 1024) throw new Error('Choose a video under 20 MB.');
    if ((asset.duration || 0) > 30000) throw new Error('Keep the video to 30 seconds.');
    setWorking('Uploading your video…');
    try {
      const { url } = await uploadStatusVideo(asset);
      await request('post', '/bookings/{id}/video', {
        params: { id: b.id },
        body: { video_url: url },
      });
      return url;
    } finally {
      setWorking('');
    }
  };
  return (
    <View style={{ gap: 8 }}>
      {!!b.loyalty_bps && (
        <Text style={styles.perk}>
          Regular’s discount: {b.loyalty_bps / 100}% off {isSeller ? 'given' : 'applied'}
        </Text>
      )}
      {!!b.pay_by_week && !b.paid && (
        <Text style={styles.perk}>
          {isSeller ? 'Pays weekly: held for them' : 'Pay weekly: held for you'} until{' '}
          {new Date(b.reserved_until).toLocaleString(undefined, {
            weekday: 'long',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </Text>
      )}
      {!!b.proof_video_url && (
        <View style={styles.box}>
          <Text style={styles.title}>
            {isSeller ? 'Video you sent the buyer' : 'Video from the seller'}
          </Text>
          <StatusVideo uri={b.proof_video_url} />
        </View>
      )}
      {!isSeller && open && !b.paid && !b.video_requested_at && !b.proof_video_url && (
        <Button
          secondary
          title="Ask the seller for a video first"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await request('post', '/bookings/{id}/video-request', { params: { id: b.id } });
            }, 'Asked. You’ll get a notification when the video is ready.')
          }
        />
      )}
      {!isSeller && !!b.video_requested_at && !b.proof_video_url && open && (
        <Text style={styles.wait}>You asked for a video. Waiting for the seller.</Text>
      )}
      {isSeller && open && !!b.video_requested_at && !b.proof_video_url && (
        <View style={styles.box}>
          <Text style={styles.title}>The buyer wants to see it first</Text>
          <Text style={styles.wait}>Record up to 30 seconds of the actual goods you’ll send.</Text>
          {working ? (
            <Text style={styles.wait}>{working}</Text>
          ) : (
            <>
              <Button
                title="Record a video"
                disabled={busy}
                onPress={() => void run(() => record('camera'), 'Video sent to the buyer.')}
              />
              <Button
                secondary
                title="Choose a video"
                disabled={busy}
                onPress={() => void run(() => record('library'), 'Video sent to the buyer.')}
              />
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderColor: '#e2f0e9',
    borderRadius: 14,
    padding: 12,
    gap: 8,
    backgroundColor: '#fff',
  },
  title: { fontSize: 14, fontWeight: '800', color: '#143022' },
  wait: { fontSize: 12.5, color: '#587667' },
  perk: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '700',
    color: '#1a7f37',
    backgroundColor: '#e4f4e8',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
});
