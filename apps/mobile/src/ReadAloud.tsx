import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Icon from './Icon';
import { useI18n } from './i18n';
import { toast } from './toast';

// The app's language → the voice to ask for. Pidgin is read by a Nigerian English voice.
const VOICES: Record<string, string[]> = {
  en: ['en-NG', 'en'],
  pcm: ['en-NG', 'en'],
  yo: ['yo-NG', 'yo'],
  ha: ['ha-NG', 'ha'],
  ig: ['ig-NG', 'ig'],
};
let voices: Promise<Speech.Voice[]> | null = null;
/** The best voice the phone has for the app's language, or a Nigerian/any English one. */
async function voiceFor(language: string) {
  voices ??= Speech.getAvailableVoicesAsync().catch(() => []);
  const all = await voices;
  const has = (code: string) =>
    all.find((v) => v.language?.toLowerCase().replace('_', '-').startsWith(code.toLowerCase()));
  for (const code of VOICES[language] || VOICES.en) {
    const v = has(code);
    if (v)
      return {
        language: v.language,
        voice: v.identifier,
        native: code.split('-')[0] === language || language === 'pcm' || language === 'en',
      };
  }
  return { language: 'en-NG', voice: undefined, native: language === 'en' || language === 'pcm' };
}

/** A small "Listen" button that reads the text aloud, for buyers who prefer hearing it. */
export default function ReadAloud({ text, label = 'Listen' }: { text: string; label?: string }) {
  const { language } = useI18n() as any;
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => void Speech.stop(), []);
  if (!text) return null;
  const toggle = async () => {
    if (speaking) {
      await Speech.stop();
      return setSpeaking(false);
    }
    const v = await voiceFor(language);
    if (!v.native) toast('Your phone has no voice for this language yet, so it’s read in English.');
    setSpeaking(true);
    Speech.speak(text, {
      language: v.language,
      voice: v.voice,
      rate: 0.95,
      onDone: () => setSpeaking(false),
      onStopped: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    });
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={speaking ? 'Stop reading' : `${label}: read this aloud`}
      onPress={() => void toggle()}
      hitSlop={8}
      style={styles.button}
    >
      <Icon name={speaking ? 'x' : 'volume'} size={15} color="#1a7f37" />
      <Text style={styles.text}>{speaking ? 'Stop' : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#e4f4e8',
  },
  text: { fontSize: 12, fontWeight: '700', color: '#1a7f37' },
});
