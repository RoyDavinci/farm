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
} as const;

export type IconName = keyof typeof paths;

export default function Icon({
  name,
  size = 22,
  color = '#1f754a',
  strokeWidth = 1.8,
}: {
  name: IconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      {name === 'search' && <Circle cx={11} cy={11} r={6.5} />}
      {name === 'pin' && <Circle cx={12} cy={9.5} r={2.5} />}
      {name === 'clock' && <Circle cx={12} cy={12} r={9} />}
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
