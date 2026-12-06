import { statusLabel } from '@ahia/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Icon, { type IconName } from './Icon';
import { reduceMotion } from './motion';

const nativeDriver = Platform.OS !== 'web';

/** True when the phone asks for reduced motion; animations are skipped then. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduced)
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => sub.remove();
  }, []);
  return reduced;
}

/** Fades and lifts its content into place (screens, cards). */
export function FadeIn({
  children,
  delay = 0,
  style,
}: {
  children: ReactNode;
  delay?: number;
  style?: any;
}) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return v.setValue(1);
    Animated.timing(v, {
      toValue: 1,
      duration: 320,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: nativeDriver,
    }).start();
  }, [reduced, delay, v]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The Ahia mark and wordmark used in the app header and sign-in screen. */
export function Brand({ size = 30, tagline }: { size?: number; tagline?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
      <Image
        source={require('../assets/icon.png')}
        style={{ width: size, height: size, borderRadius: size * 0.28 }}
        accessibilityIgnoresInvertColors
      />
      <View>
        <Text style={[s.brand, { fontSize: size * 0.72, lineHeight: size * 0.8 }]}>ahia</Text>
        {tagline && <Text style={s.tagline}>{tagline}</Text>}
      </View>
    </View>
  );
}

/** Gently grows and shrinks its content forever (play buttons, live dots). */
export function Pulse({ children, style }: { children: ReactNode; style?: any }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: nativeDriver,
        }),
        Animated.timing(v, {
          toValue: 0,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: nativeDriver,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, v]);
  return (
    <Animated.View
      style={[
        style,
        { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A Pressable that sinks slightly while pressed (cards, tiles). */
export function PressScale({ children, style, wrapStyle, onPress, ...props }: any) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) =>
    reduced ||
    Animated.spring(v, {
      toValue,
      speed: 40,
      bounciness: 6,
      useNativeDriver: nativeDriver,
    }).start();
  return (
    <Pressable
      {...props}
      style={wrapStyle}
      onPress={onPress}
      onPressIn={() => to(0.96)}
      onPressOut={() => to(1)}
    >
      {({ hovered }: any) => (
        <Animated.View style={[style, hovered && hoverLift, { transform: [{ scale: v }] }]}>
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}
// A slight lift and shadow when the mouse is over a card (computers only).
const hoverLift =
  Platform.OS === 'web'
    ? ({ boxShadow: '0 8px 22px rgba(20, 60, 40, 0.14)', marginTop: -2, marginBottom: 2 } as any)
    : null;

/**
 * Screen size: phones get the bottom tabs and one column; computers (1024 px and wider) get the
 * top navigation, wider grids and a two-column product page.
 */
export function useLayout() {
  const { width } = useWindowDimensions();
  const desktop = width >= 1024,
    tablet = width >= 768 && !desktop;
  // Product grid columns: 2 on phones, 3 on tablets, 4 to 6 on computers.
  const columns = width >= 1440 ? 6 : width >= 1200 ? 5 : desktop ? 4 : tablet ? 3 : 2;
  return { width, desktop, tablet, phone: width < 768, columns };
}

export const categories = ['All', 'Vegetables', 'Fruit', 'Grains', 'Tubers', 'Livestock', 'Other'];
/** A line icon for a category: shown where a product has no photo yet. */
export const produceIcon = (category: string): IconName =>
  (
    ({
      Vegetables: 'leaf',
      Fruit: 'leaf',
      Grains: 'leaf',
      Tubers: 'leaf',
      Livestock: 'egg',
      'Phones & electronics': 'phone',
      'Auto & spare parts': 'car',
      'Baby & kids': 'smile',
      'Food & groceries': 'basket',
      'Sports & hobbies': 'star',
      'Tools & building materials': 'hammer',
      'Fashion & accessories': 'shirt',
      'Home & kitchen': 'home',
      Furniture: 'sofa',
      'Beauty & personal care': 'bottle',
      'Books & stationery': 'book',
      Other: 'package',
    }) as Record<string, IconName>
  )[category] || 'package';
export function ProduceIcon({ category, size = 40 }: { category: string; size?: number }) {
  return <Icon name={produceIcon(category)} size={size} color="#2f8a5c" strokeWidth={1.5} />;
}
export function Field({ label, required, hint, ...props }: any) {
  // The visible label is also the field's accessible name, so screen readers announce it.
  const name = `${label}${required ? ', required' : ''}`;
  return (
    <View style={s.field}>
      <Text style={s.label}>
        {label}
        {required ? <Text style={{ color: '#b3412a' }}> *</Text> : null}
      </Text>
      <TextInput
        style={[s.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }]}
        placeholderTextColor="#7d978a"
        accessibilityLabel={name}
        {...(required ? ({ 'aria-required': true } as any) : {})}
        {...props}
      />
      {!!hint && <Text style={s.small}>{hint}</Text>}
    </View>
  );
}
/**
 * A labelled dropdown: tap to open the list, type to narrow it, tap to choose. "Other" lets
 * people type a place the list doesn't have (SS-1).
 */
export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  required,
  disabled,
  allowOther,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  allowOther?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [filter, setFilter] = useState(''),
    [other, setOther] = useState(false);
  const custom = !!value && !options.includes(value);
  const shown = options.filter((o) => o.toLowerCase().includes(filter.trim().toLowerCase()));
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setFilter('');
  };
  if (other || (custom && allowOther))
    return (
      <Field
        label={label}
        required={required}
        value={value}
        onChangeText={onChange}
        placeholder={`Type the ${label.toLowerCase()}`}
        hint={
          <Text style={s.link} onPress={() => (setOther(false), onChange(''))}>
            Choose from the list instead
          </Text>
        }
      />
    );
  return (
    <View style={s.field}>
      <Text style={s.label}>
        {label}
        {required ? <Text style={{ color: '#b3412a' }}> *</Text> : null}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}${required ? ', required' : ''}: ${value || 'not chosen'}`}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ hovered }: any) => [
          s.input,
          s.select,
          hovered && !disabled && { borderColor: '#1a7f37' },
          disabled && { backgroundColor: '#f1f3f2' },
        ]}
      >
        <Text style={[s.selectText, !value && { color: '#7d978a' }]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Text style={s.selectArrow}>⌄</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.popupBackdrop}>
          <View style={[s.popup, { maxHeight: '80%', width: '100%' }]}>
            <Text style={s.popupTitle}>{label}</Text>
            {options.length > 8 && (
              <TextInput
                style={s.input}
                accessibilityLabel={`Search ${label}`}
                placeholder="Type to search"
                placeholderTextColor="#7d978a"
                value={filter}
                onChangeText={setFilter}
                autoFocus={Platform.OS === 'web'}
              />
            )}
            <ScrollView style={{ maxHeight: 380 }} keyboardShouldPersistTaps="handled">
              {shown.map((o) => (
                <Pressable
                  key={o}
                  accessibilityRole="button"
                  accessibilityState={{ selected: o === value }}
                  onPress={() => pick(o)}
                  style={({ hovered }: any) => [
                    s.option,
                    hovered && { backgroundColor: '#eef7f2' },
                    o === value && { backgroundColor: '#e2f3ea' },
                  ]}
                >
                  <Text style={s.body}>{o}</Text>
                </Pressable>
              ))}
              {allowOther && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setOther(true);
                    setOpen(false);
                    onChange('');
                  }}
                  style={s.option}
                >
                  <Text style={s.link}>Other (type it)</Text>
                </Pressable>
              )}
            </ScrollView>
            <Button secondary title="Close" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

/**
 * A photo that fades in once loaded, over a soft placeholder (a blurred small copy when there is
 * one, else the brand's pale green), instead of popping in. With "Reduce motion", no fade.
 */
export function FadeImage({
  uri,
  placeholder,
  style,
  resizeMode = 'cover',
  accessibilityLabel,
}: {
  uri: string;
  /** A small version (thumbnail) shown blurred until the full photo arrives. */
  placeholder?: string | null;
  style?: any;
  resizeMode?: 'cover' | 'contain';
  accessibilityLabel?: string;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const [loaded, setLoaded] = useState(false);
  return (
    <View style={[style, { backgroundColor: '#eaf3ee', overflow: 'hidden' }]}>
      {!!placeholder && placeholder !== uri && !loaded && (
        <Image
          source={{ uri: placeholder }}
          blurRadius={8}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      )}
      <Animated.Image
        source={{ uri }}
        accessibilityLabel={accessibilityLabel}
        resizeMode={resizeMode}
        onLoad={() => {
          setLoaded(true);
          Animated.timing(opacity, {
            toValue: 1,
            duration: reduceMotion() ? 0 : 260,
            useNativeDriver: nativeDriver,
          }).start();
        }}
        style={[StyleSheet.absoluteFill, { opacity }]}
      />
    </View>
  );
}

/** Grey placeholder rows while a list loads, gently pulsing (still with "Reduce motion"). */
export function SkeletonRows({ rows = 3, thumb = true }: { rows?: number; thumb?: boolean }) {
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (reduceMotion()) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: nativeDriver }),
        Animated.timing(pulse, { toValue: 0.55, duration: 650, useNativeDriver: nativeDriver }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, []);
  return (
    <Animated.View
      style={{ gap: 12, opacity: pulse }}
      accessibilityLabel="Loading"
      accessibilityRole="progressbar"
    >
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={sk.row}>
          {thumb && <View style={sk.thumb} />}
          <View style={{ flex: 1, gap: 8 }}>
            <View style={[sk.bar, { width: `${70 - i * 8}%` }]} />
            <View style={[sk.bar, { width: '40%', height: 10 }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}
const sk = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e3eee8',
    backgroundColor: '#fff',
  },
  thumb: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#e6efea' },
  bar: { height: 13, borderRadius: 6, backgroundColor: '#e6efea' },
});

export function Button({
  title,
  onPress,
  disabled,
  secondary,
  loading,
  done,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  /** Working: a spinner beside the title (the button is disabled meanwhile). */
  loading?: boolean;
  /** It worked: a tick beside the title, shown briefly before moving on. */
  done?: boolean;
}) {
  // A gentle spring: the button sinks slightly while pressed and settles back.
  const scale = useRef(new Animated.Value(1)).current;
  const spring = (to: number) =>
    Animated.spring(scale, {
      toValue: to,
      speed: 40,
      bounciness: to === 1 ? 6 : 0,
      useNativeDriver: nativeDriver,
    }).start();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        onPressIn={() => !disabled && spring(0.97)}
        onPressOut={() => spring(1)}
        disabled={disabled || loading || done}
        accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
        style={({ pressed, hovered }: any) => [
          s.button,
          (loading || done) && { flexDirection: 'row', justifyContent: 'center', gap: 8 },
          secondary && s.secondary,
          hovered && !disabled && (secondary ? s.secondaryHover : s.buttonHover),
          disabled && !loading && !done && s.buttonDisabled,
          done && { backgroundColor: '#17643d' },
          pressed && { opacity: 0.9 },
        ]}
      >
        {loading && <ActivityIndicator size="small" color={secondary ? '#1a7f37' : '#fff'} />}
        {done && (
          <Icon name="check" size={18} color={secondary ? '#1a7f37' : '#fff'} strokeWidth={2.6} />
        )}
        <Text
          style={[
            s.buttonText,
            secondary && s.secondaryText,
            disabled && !loading && !done && s.disabledText,
          ]}
        >
          {title}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
export function Chip({
  title,
  active,
  onPress,
  disabled,
}: {
  title: string;
  active: boolean;
  onPress: () => void;
  /** Sold out or not available: greyed and struck through, still announced. */
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled: !!disabled }}
      {...({ 'aria-pressed': active } as any)}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }: any) => [
        s.chip,
        hovered && !active && !disabled && s.chipHover,
        active && s.chipActive,
        disabled && s.chipDisabled,
      ]}
    >
      <Text
        style={[
          s.chipText,
          active && { color: '#fff' },
          disabled && { color: '#8a9c92', textDecorationLine: 'line-through' },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Badge({ status }: { status: string }) {
  return (
    <View
      style={[
        s.badge,
        ['APPROVED', 'ACTIVE', 'COMPLETED', 'PAID'].includes(status) && {
          backgroundColor: '#e3f6ec',
        },
      ]}
    >
      <Text style={s.badgeText}>• {statusLabel(status)}</Text>
    </View>
  );
}
export function Alert({ text, error }: { text: string; error?: boolean }) {
  return (
    <View accessibilityRole="alert" style={[s.alert, error && { backgroundColor: '#f9eade' }]}>
      <Text style={[s.alertText, error && { color: '#9b553c' }]}>{text}</Text>
    </View>
  );
}
export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <View style={s.empty}>
      <Icon name="package" size={36} color="#2f8a5c" strokeWidth={1.5} />
      <Text style={s.sectionTitle}>{title}</Text>
      <Text style={[s.body, { textAlign: 'center' }]}>{text}</Text>
    </View>
  );
}
export function Back({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ paddingVertical: 6 }}>
      <Text style={s.link}>← Back</Text>
    </Pressable>
  );
}
export const s = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: '#f3faf5' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 15,
    backgroundColor: '#f5fcf9',
  },
  topbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5f2ec',
  },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  logo: { fontSize: 30, color: '#1a7f37' },
  brand: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.9,
    color: '#14532d',
  },
  countBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#e5372b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  countText: { fontSize: 10, fontWeight: '900', color: '#fff' },
  tagline: { fontSize: 10, color: '#1a7f37', fontWeight: '700', marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingLeft: 5,
    paddingRight: 10,
    borderRadius: 20,
    backgroundColor: '#e4f4e8',
    borderWidth: 1,
    borderColor: '#cfe9d6',
    maxWidth: 130,
  },
  walletPillIconBox: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#22c55e',
    borderWidth: 2,
    borderColor: '#fff',
  },
  walletPillIcon: { fontSize: 16 },
  signInPill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  walletPillText: { fontSize: 14, fontWeight: '700', color: '#18432e' },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f9f5',
  },
  iconButtonTight: { width: 38, height: 38, borderRadius: 19 },
  avatar: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 22,
    gap: 17,
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    paddingBottom: 25,
  },
  // Computers: content up to 1280 px wide.
  contentWide: { maxWidth: 1280, paddingHorizontal: 32, paddingTop: 26 },
  auth: {
    padding: 28,
    paddingTop: 38,
    gap: 19,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  authHero: { marginTop: 28, paddingBottom: 5 },
  authTitle: {
    fontSize: 38,
    fontWeight: '700',
    lineHeight: 45,
    color: '#184830',
    letterSpacing: -1.2,
    marginVertical: 15,
  },
  harvest: {
    fontSize: 48,
    marginTop: 24,
    marginBottom: 6,
    textAlign: 'center',
  },
  authTabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#d3e7dd',
    marginBottom: 5,
  },
  authTab: { flex: 1, padding: 13, alignItems: 'center' },
  authTabActive: { borderBottomWidth: 2, borderColor: '#1a7f37' },
  greeting: { gap: 9 },
  eyebrow: {
    fontSize: 9,
    letterSpacing: 1.5,
    color: '#487f64',
    fontWeight: '600',
  },
  heading: {
    fontSize: 32,
    fontWeight: '700',
    color: '#184730',
    letterSpacing: -1,
    lineHeight: 39,
  },
  subtitle: { fontSize: 14, lineHeight: 21, color: '#476656', marginBottom: 3 },
  body: { fontSize: 14, lineHeight: 22, color: '#3f5f4f' },
  bold: { fontSize: 14, fontWeight: '600', color: '#254c39' },
  muted: { fontSize: 13, color: '#4a6858', lineHeight: 20 },
  small: { fontSize: 12, color: '#4a6858', lineHeight: 18 },
  fine: { fontSize: 12, color: '#4a6858', lineHeight: 18 },
  hero: {
    backgroundColor: '#195135',
    padding: 23,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 5,
    overflow: 'hidden',
    minHeight: 174,
  },
  heroEyebrow: { color: '#8ce2b7', fontSize: 8, letterSpacing: 1.3 },
  heroTitle: {
    fontSize: 27,
    lineHeight: 34,
    fontWeight: '600',
    color: '#d6f7e6',
    marginVertical: 12,
    letterSpacing: -0.6,
  },
  heroText: { fontSize: 11, lineHeight: 18, color: '#8bc9aa', maxWidth: 240 },
  heroEmoji: {
    fontSize: 76,
    marginLeft: 10,
    transform: [{ rotate: '-12deg' }],
  },
  search: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d7eae0',
    borderRadius: 9,
    padding: 14,
    fontSize: 12,
    color: '#254c39',
  },
  cityInput: {
    fontSize: 11,
    color: '#43735b',
    paddingHorizontal: 5,
    paddingBottom: 2,
  },
  chipRow: { gap: 8, paddingVertical: 3 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: '#fff',
    borderRadius: 20,
    minHeight: 40,
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#b9d8c8',
  },
  chipActive: { backgroundColor: '#237d50', borderColor: '#237d50' },
  chipHover: { backgroundColor: '#eef7f2', borderColor: '#1a7f37' },
  chipDisabled: { backgroundColor: '#f1f3f2', borderColor: '#dfe5e2' },
  chipText: { fontSize: 13, color: '#2f5a45', fontWeight: '600' },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#224b37',
    marginTop: 10,
    marginBottom: 4,
    letterSpacing: -0.3,
  },
  productGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 13 },
  product: {
    width: '47.8%',
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#ddefe6',
  },
  productPicture: {
    height: 143,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  productEmoji: { fontSize: 68 },
  freshTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: '#ffffffc9',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 4,
  },
  tagText: {
    fontSize: 6,
    letterSpacing: 0.8,
    color: '#3d7459',
    fontWeight: '700',
  },
  productBody: { padding: 13, gap: 7 },
  productName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#264d39',
    lineHeight: 18,
  },
  productPrice: {
    fontSize: 14,
    fontWeight: '600',
    color: '#245b40',
    marginTop: 4,
  },
  price: {
    fontSize: 22,
    fontWeight: '600',
    color: '#245b40',
    letterSpacing: -0.5,
  },
  detailHero: {
    padding: 30,
    backgroundColor: '#dcf4e8',
    borderRadius: 15,
    alignItems: 'center',
    gap: 20,
  },
  detailEmoji: { fontSize: 110 },
  field: { gap: 8 },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectText: { flex: 1, fontSize: 15, color: '#1e4632' },
  selectArrow: { fontSize: 18, color: '#2f5a45', marginLeft: 8 },
  option: { paddingVertical: 12, paddingHorizontal: 10, borderRadius: 8 },
  label: { fontSize: 13, fontWeight: '600', color: '#2f5a45' },
  input: {
    padding: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1e9dd',
    borderRadius: 8,
    fontSize: 15,
    color: '#1e4632',
  },
  button: {
    backgroundColor: '#1a7f37',
    borderRadius: 8,
    paddingVertical: 15,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondary: {
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#1a7f37',
  },
  secondaryText: { color: '#1a7f37' },
  buttonHover: { backgroundColor: '#175c3a' },
  secondaryHover: { backgroundColor: '#eef7f2' },
  // Disabled looks clearly different from secondary: grey, no outline colour.
  buttonDisabled: { backgroundColor: '#dfe5e2', borderColor: '#dfe5e2' },
  disabledText: { color: '#73847b' },
  sellerInfo: {
    gap: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#d5ece0',
    paddingVertical: 20,
    marginVertical: 5,
  },
  sellerStrip: { gap: 12 },
  orderCard: {
    padding: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d9ebe2',
    borderRadius: 12,
    gap: 14,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#264d39',
    flexShrink: 1,
  },
  orderSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#e8f4ee',
  },
  badge: {
    backgroundColor: '#e0f4ea',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 5,
    alignSelf: 'flex-start',
  },
  badgeText: { color: '#2f6a4d', fontSize: 11, textTransform: 'capitalize' },
  actions: { gap: 12, marginTop: 8 },
  inlineActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  popupBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,30,20,0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  popup: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 22,
    gap: 14,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  popupTitle: { fontSize: 18, fontWeight: '700', color: '#184730' },
  locationBox: {
    padding: 15,
    backgroundColor: '#eff9f4',
    borderRadius: 8,
    gap: 11,
  },
  codeBox: {
    alignItems: 'center',
    padding: 18,
    borderWidth: 1,
    borderColor: '#c4ecd8',
    backgroundColor: '#ecfbf3',
    borderRadius: 8,
    gap: 10,
  },
  pickupCode: {
    fontSize: 34,
    letterSpacing: 7,
    color: '#256042',
    fontWeight: '700',
  },
  link: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1a7f37',
    paddingVertical: 4,
  },
  alert: { backgroundColor: '#e1f5eb', padding: 14, borderRadius: 8 },
  alertText: { fontSize: 14, lineHeight: 20, color: '#1f6a45' },
  demo: { backgroundColor: '#e0f2e9', padding: 9, borderRadius: 5 },
  acting: {
    backgroundColor: '#fff4d6',
    borderColor: '#e9c46a',
    borderWidth: 1,
    padding: 10,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actingText: { flex: 1, color: '#5a4200', fontSize: 13, fontWeight: '600' },
  actingSwitch: { color: '#1a7f37', fontWeight: '800', fontSize: 13 },
  demoText: {
    color: '#978456',
    fontSize: 8,
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  balanceCard: {
    padding: 26,
    backgroundColor: '#1c5036',
    borderRadius: 13,
    gap: 15,
    marginVertical: 5,
  },
  balance: {
    fontSize: 39,
    color: '#dcf7ea',
    fontWeight: '600',
    letterSpacing: -1,
  },
  walletEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderColor: '#dbede4',
    gap: 12,
  },
  timeline: { borderLeftWidth: 2, borderColor: '#8bd5b0', padding: 15, gap: 8 },
  empty: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    gap: 10,
  },
  emptyIcon: { fontSize: 35, color: '#75b997' },
  bottomNote: {
    fontSize: 12,
    color: '#4a6858',
    textAlign: 'center',
    paddingVertical: 18,
  },
});
