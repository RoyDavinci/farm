import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Icon from './Icon';

/**
 * Photos full screen on black: swipe (or ←/→ on a keyboard) between them, pinch to zoom on
 * phones, tap the photo to zoom in on computers, Escape or × to close.
 */
export default function PhotoViewer({
  images,
  start,
  title,
  onClose,
}: {
  images: string[];
  start: number;
  title: string;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(start),
    [zoomed, setZoomed] = useState(false);
  const pager = useRef<any>(null);
  const go = (i: number) => {
    const next = Math.max(0, Math.min(images.length - 1, i));
    setIndex(next);
    setZoomed(false);
    pager.current?.scrollTo({ x: next * width, animated: true });
  };
  useEffect(() => {
    const t = setTimeout(() => pager.current?.scrollTo({ x: start * width, animated: false }), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, width]);
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={onClose}>
      <View style={styles.back} accessibilityViewIsModal>
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            const i = Math.round(e.nativeEvent.contentOffset.x / width);
            if (i !== index) {
              setIndex(i);
              setZoomed(false);
            }
          }}
        >
          {images.map((url, i) => (
            <ScrollView
              key={url}
              style={{ width, height }}
              contentContainerStyle={{
                width,
                height,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              maximumZoomScale={4}
              minimumZoomScale={1}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              <Pressable
                accessibilityLabel={`${title}, photo ${i + 1} of ${images.length}${zoomed ? ', zoomed in' : ''}`}
                onPress={() => Platform.OS === 'web' && setZoomed(!zoomed)}
                style={{ width, height }}
              >
                <Image
                  source={{ uri: url }}
                  style={[
                    { width, height },
                    zoomed && i === index && Platform.OS === 'web' && { transform: [{ scale: 2 }] },
                  ]}
                  resizeMode="contain"
                />
              </Pressable>
            </ScrollView>
          ))}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close photos"
          onPress={onClose}
          style={[styles.round, { top: 18, right: 18 }]}
        >
          <Icon name="x" size={22} color="#fff" />
        </Pressable>
        {images.length > 1 && (
          <>
            <Text style={styles.counter}>
              {index + 1} / {images.length}
            </Text>
            {index > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous photo"
                onPress={() => go(index - 1)}
                style={[styles.round, { left: 18, top: height / 2 - 24 }]}
              >
                <Icon name="back" size={24} color="#fff" />
              </Pressable>
            )}
            {index < images.length - 1 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next photo"
                onPress={() => go(index + 1)}
                style={[styles.round, { right: 18, top: height / 2 - 24 }]}
              >
                <Icon name="chevronRight" size={24} color="#fff" />
              </Pressable>
            )}
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, backgroundColor: '#000' },
  round: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counter: {
    position: 'absolute',
    bottom: 28,
    alignSelf: 'center',
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    overflow: 'hidden',
  },
});
