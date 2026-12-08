import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Icon from './Icon';
import { request } from './request';
import { toast } from './toast';
import { Button, Chip, Field } from './ui';
import { setFeedbackOpener } from './usage';

const kinds = [
  ['confusing', 'Something is confusing'],
  ['problem', 'Something went wrong'],
  ['suggestion', 'An idea'],
  ['request', 'A service I want'],
  ['praise', 'I like something'],
] as const;
type Kind = (typeof kinds)[number][0];

/**
 * "Send feedback": tell Ahia what is confusing, broken, missing or good, without leaving the app.
 * Mounted once in App; opened with openFeedback() from Account, All Services and elsewhere.
 */
export default function FeedbackSheet({ signedIn }: { signedIn: boolean }) {
  const [screen, setScreen] = useState<string | undefined>();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind | null>(null);
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState(0);
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setFeedbackOpener((from) => {
      setScreen(from);
      setOpen(true);
    });
    return () => setFeedbackOpener(null);
  }, []);
  const close = () => {
    setOpen(false);
    setError('');
  };
  const send = async () => {
    if (!kind) return setError('Choose what your feedback is about.');
    if (message.trim().length < 3) return setError('Tell us a little more.');
    setBusy(true);
    setError('');
    try {
      await request('post', '/feedback', {
        body: {
          kind,
          message: message.trim(),
          rating: rating || undefined,
          screen,
          contact: !signedIn && contact.trim() ? contact.trim() : undefined,
          platform: Platform.OS,
          app_version: Constants.expoConfig?.version,
        },
      });
      setKind(null);
      setMessage('');
      setRating(0);
      setContact('');
      close();
      toast('Thank you! The Ahia team reads every message.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.wrap}
        pointerEvents="box-none"
      >
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.head}>
            <Text accessibilityRole="header" style={styles.title}>
              Send Feedback
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={close}
              hitSlop={10}
            >
              <Icon name="x" size={22} color="#13321f" />
            </Pressable>
          </View>
          <Text style={styles.sub}>
            Tell us what’s confusing, what’s missing or what you like. It helps us decide what to
            improve next.
          </Text>
          <Text style={styles.label}>What is it about?</Text>
          <View style={styles.chips}>
            {kinds.map(([k, text]) => (
              <Chip key={k} title={text} active={kind === k} onPress={() => setKind(k)} />
            ))}
          </View>
          <Field
            label="Your message"
            required
            multiline
            maxLength={1000}
            value={message}
            onChangeText={setMessage}
            placeholder="For example: I couldn’t find where to redeem a voucher."
          />
          <Text style={styles.label}>How is Ahia for you? (optional)</Text>
          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                accessibilityRole="button"
                accessibilityLabel={`${n} out of 5`}
                accessibilityState={{ selected: rating === n }}
                onPress={() => setRating(rating === n ? 0 : n)}
                hitSlop={4}
              >
                <Text style={[styles.star, n <= rating && styles.starOn]}>★</Text>
              </Pressable>
            ))}
          </View>
          {!signedIn && (
            <Field
              label="Phone or email, if you’d like a reply (optional)"
              value={contact}
              onChangeText={setContact}
              maxLength={100}
            />
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <Button title="Send" onPress={() => void send()} loading={busy} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,30,20,0.45)' },
  wrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 18,
    gap: 10,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '900', color: '#1a6b34' },
  sub: { fontSize: 13.5, color: '#4a6858', lineHeight: 19 },
  label: { fontSize: 13.5, fontWeight: '700', color: '#2c4d3c', marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stars: { flexDirection: 'row', gap: 6 },
  star: { fontSize: 30, color: '#d5e2db' },
  starOn: { color: '#f5a524' },
  error: { color: '#b3412a', fontSize: 13.5 },
});
