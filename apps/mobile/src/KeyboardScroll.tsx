import {
  type ComponentRef,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Keyboard, Platform, ScrollView, TextInput, type ScrollViewProps } from 'react-native';

const GAP = 24;
type ScrollRef = ComponentRef<typeof ScrollView>;

/**
 * A ScrollView that keeps the field being typed in visible above the on-screen keyboard.
 *
 * Phones that draw edge to edge (most Android phones now) no longer shrink the app when the
 * keyboard opens, so the keyboard simply covers the lower part of a form. While the keyboard is
 * up this adds room the size of the keyboard at the bottom (so the last fields can scroll up),
 * and scrolls the focused field to just above the keyboard, also when you tap the next field.
 * On the web the browser handles this itself, so it is a plain ScrollView there.
 */
export const KeyboardScroll = forwardRef<ScrollRef, ScrollViewProps>(function KeyboardScroll(
  { contentContainerStyle, onScroll, onTouchEnd, ...props },
  ref,
) {
  const inner = useRef<ScrollRef>(null);
  useImperativeHandle(ref, () => inner.current as ScrollRef);
  const [keyboard, setKeyboard] = useState(0);
  const keyboardTop = useRef(0);
  const offset = useRef(0);

  // Scrolls the focused field so its bottom sits a little above the keyboard.
  const reveal = () => {
    const field = TextInput.State.currentlyFocusedInput?.() as any;
    if (!field?.measureInWindow || !keyboardTop.current) return;
    field.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      const hidden = y + h + GAP - keyboardTop.current;
      if (hidden > 0) inner.current?.scrollTo({ y: offset.current + hidden, animated: true });
    });
  };

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      setKeyboard(e.endCoordinates.height);
      // Wait for the extra room to be laid out before scrolling into it.
      setTimeout(reveal, 80);
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      keyboardTop.current = 0;
      setKeyboard(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return (
    <ScrollView
      ref={inner}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      {...props}
      onScroll={(e) => {
        offset.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      }}
      // Tapping another field while the keyboard is open: bring that one into view too.
      onTouchEnd={(e) => {
        onTouchEnd?.(e);
        if (keyboard) setTimeout(reveal, 120);
      }}
      contentContainerStyle={[
        contentContainerStyle,
        keyboard ? { paddingBottom: keyboard + GAP } : null,
      ]}
    />
  );
});
