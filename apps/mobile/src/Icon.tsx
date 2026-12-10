import Svg, { Circle, Path } from 'react-native-svg';

/**
 * Ahia's one icon set: simple line icons drawn on a 24 px grid, coloured with the brand green by
 * default. Use these instead of emoji so icons look the same on every phone and computer.
 */
const paths = {
  home: 'M3 11 12 3l9 8M5 9.5V20h5v-6h4v6h5V9.5',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  orders: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  chat: 'M4 4h16v13H9l-5 4zM8 8h8M8 12h5',
  cart: 'M3 4h2l2.4 11h10.2L20 8H6.2',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h11v3M16 13.5h.01',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0',
  user: 'M5 21v-2a7 7 0 0 1 14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  search: 'm16 16 4.5 4.5',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z',
  bike: 'M5.5 17.5a3 3 0 1 0 0-.01M18.5 17.5a3 3 0 1 0 0-.01M5.5 17.5 9 10h6l3.5 7.5M12 10l-2-4H7m8 4 1.5-3H19',
  store:
    'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0',
  tag: 'M3 12 11 4h9v9l-8 8zM15.5 8.5h.01',
  users:
    'M3 20v-1.5A5.5 5.5 0 0 1 8.5 13h1a5.5 5.5 0 0 1 5.5 5.5V20M12.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3.5 3.5 0 0 1 0 7M18 13.5a5 5 0 0 1 3 4.5V20',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-4.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 15.5a1.5 1.5 0 0 1 2.5-1.7L8 16',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  flame:
    'M12 21a6 6 0 0 0 6-6c0-4-3-6-4-9-1.5 2-2 3.5-2 5-1-1-1.5-2-1.5-3C7.5 10 6 12.5 6 15a6 6 0 0 0 6 6z',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  share:
    'M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  heart: 'M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20z',
  chevronDown: 'm6 9 6 6 6-6',
  chevronRight: 'm9 6 6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  x: 'M6 6l12 12M18 6 6 18',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM9 12l2 2 4-4',
  check: 'm5 12 5 5 9-10',
  filter: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  briefcase: 'M4 7h16v13H4zM9 7V4h6v3M4 12h16',
  package: 'M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10',
  sparkles:
    'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18',
  flag: 'M5 21V4h11l-1.5 4L16 12H5',
  more: '',
  sell: 'M3 12 9 3h10l2 10-9 8zM15 7h.01',
  car: 'M3 16h2m4 0h6m4 0h2M5 12l3-6h8l3 6M3 12h18v6H3zM8 6V4h8v2',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  clock: 'M12 7v5l3 2',
  leaf: 'M5 19C5 10 11 5 20 4c0 9-5 15-14 15zM5 19l8-8',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2',
  volume: 'M4 9v6h4l5 4V5L8 9zM16 9a3 3 0 0 1 0 6M18.5 6.5a7 7 0 0 1 0 11',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6',
  shirt: 'M8 4 4 7l2 4 2-1v10h8V10l2 1 2-4-4-3c-.5 1.5-2 2.5-4 2.5S8.5 5.5 8 4z',
  hammer: 'M14 6l4 4M4 20l9-9M12 4l3-1 6 6-1 3-2-2-3 1-3-3 1-3z',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19',
  sofa: 'M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 11a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v6H3zM5 17v2M19 17v2',
  smile: 'M9 10h.01M15 10h.01M8.5 14.5a4.5 4.5 0 0 0 7 0',
  bottle: 'M10 3h4v3l2 3v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3zM8 13h8',
  egg: 'M12 21c-4 0-6.5-3-6.5-7S8.5 3 12 3s6.5 7 6.5 11-2.5 7-6.5 7z',
  basket: 'M3 10h18l-2 10H5zM7 10l4-6M17 10l-4-6M9 14v3M15 14v3',
  pot: 'M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM2 10h20M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2',
  party: 'M4 20 8 8l8 8zM14 4l1 2M19 5l-2 2M20 10l-2-.5M11 3v2',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  alert: 'M12 4 2.5 20h19zM12 10v4M12 17h.01',
  megaphone: 'M3 10v4h3l7 4V6L6 10zM16 9a3 3 0 0 1 0 6M19 7a6 6 0 0 1 0 10',
  card: 'M3 6h18v12H3zM3 10h18M7 15h3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  video: 'M3 7h12v10H3zM15 10.5 21 7v10l-6-3.5',
  chevron: 'M9 6l6 6-6 6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  send: 'M21 3 3 10.5l7 3 3 7.5zM10 13.5 21 3',
  download: 'M12 4v11m-5-5 5 5 5-5M5 20h14',
  chart: 'M4 20V11M10 20V5M16 20v-6M3 20h18',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M4 12h16',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
  handshake: 'M3 12l4-4 4 2 3-2 4 1 3 3M7 8v0M3 12l6 6 2-1 2 2 2-1 2 1 4-5M11 15l2 2',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1-3-5-4-5-1 0 1 1 1 5 1zm0 0c1-3 5-4 5-1 0 1-1 1-5 1',
} as const;

export type IconName = keyof typeof paths;

export default function Icon({
  name,
  size = 22,
  color = '#1a7f37',
  strokeWidth = 1.8,
  fill = 'none',
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
  /** Filled shapes (a saved heart, a rated star). */
  fill?: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      {name === 'search' && <Circle cx={11} cy={11} r={6.5} />}
      {name === 'pin' && <Circle cx={12} cy={9.5} r={2.5} />}
      {(name === 'clock' || name === 'smile') && <Circle cx={12} cy={12} r={9} />}
      {name === 'camera' && <Circle cx={12} cy={13} r={3.5} />}
      {name === 'cart' && (
        <>
          <Circle cx={9} cy={19.5} r={1.3} />
          <Circle cx={17} cy={19.5} r={1.3} />
        </>
      )}
      {name === 'filter' && (
        <>
          <Circle cx={16} cy={6} r={2} />
          <Circle cx={10} cy={12} r={2} />
          <Circle cx={18} cy={18} r={2} />
        </>
      )}
      {name === 'more' ? (
        [5, 12, 19].map((x) => <Circle key={x} cx={x} cy={12} r={1.6} fill={color} stroke="none" />)
      ) : (
        <Path d={paths[name]} />
      )}
    </Svg>
  );
}
