import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Icon from './Icon';
import { useI18n } from './i18n';
import { toast } from './toast';

// The app's language → what the phone listens for. Pidgin is heard as Nigerian English.
const LOCALES: Record<string, string> = {
  en: 'en-NG',
  pcm: 'en-NG',
  yo: 'yo-NG',
  ha: 'ha-NG',
  ig: 'ig-NG',
};

function available() {
  try {
    return ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

/**
 * Voice search: tap the microphone, say what you want ("two tins of milk", "ata rodo"), and it
 * becomes the search. Hidden where the phone or browser can't turn speech into text.
 */
export default function VoiceSearch({ onText }: { onText: (text: string) => void }) {
  const { language } = useI18n() as any;
  const [listening, setListening] = useState(false);
  const [can] = useState(available);
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript?.trim();
    if (text) onText(text);
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false);
    if (e.error !== 'aborted' && e.error !== 'no-speech')
      toast(
        e.error === 'language-not-supported'
          ? 'Voice search isn’t available in this language on your phone. Try English.'
          : 'Couldn’t hear that. Try again, or type your search.',
        { tone: 'error' },
      );
  });
  if (!can) return null;
  const start = async () => {
    if (listening) return ExpoSpeechRecognitionModule.stop();
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted)
      return toast('Allow the microphone to search by voice.', { tone: 'error' });
    setListening(true);
    ExpoSpeechRecognitionModule.start({
      lang: LOCALES[language] || 'en-NG',
      interimResults: true,
      maxAlternatives: 1,
      continuous: false,
    });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listening ? 'Stop listening' : 'Search by voice'}
      accessibilityState={{ busy: listening }}
      onPress={() => void start()}
      hitSlop={6}
      style={[styles.mic, listening && styles.micOn]}
    >
      <View>
        <MicIcon on={listening} />
      </View>
    </Pressable>
  );
}

function MicIcon({ on }: { on: boolean }) {
  return <Icon name="mic" size={18} color={on ? '#fff' : '#4a6858'} strokeWidth={2} />;
}

const styles = StyleSheet.create({
  mic: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOn: { backgroundColor: '#d63a2c' },
});
