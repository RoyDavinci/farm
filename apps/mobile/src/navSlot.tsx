import { useEffect, useReducer, type ReactNode } from 'react';

/**
 * A spot in the desktop top bar that a page can fill (Home puts "Shopping near …" there, so the
 * location sits beside the search box like on other shops). Same approach as footer.tsx.
 */
let current: ReactNode = null;
const listeners = new Set<() => void>();
const set = (node: ReactNode) => {
  current = node;
  listeners.forEach((l) => l());
};

export function NavSlotHost() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(redraw);
    return () => void listeners.delete(redraw);
  }, []);
  return <>{current}</>;
}

export function useNavSlot(node: ReactNode) {
  useEffect(() => set(node));
  useEffect(() => () => set(null), []);
}
