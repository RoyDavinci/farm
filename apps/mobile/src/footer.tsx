import { useEffect, useReducer, type ReactNode } from 'react';

/**
 * A bar pinned under the page on phones (the product page's price and Book button). A page sets it
 * with useFooter; the app shows it between the page and the bottom tabs. Kept outside React state
 * so updating the bar doesn't redraw the whole app.
 */
let current: ReactNode = null;
const listeners = new Set<() => void>();
const set = (node: ReactNode) => {
  current = node;
  listeners.forEach((l) => l());
};

export function FooterHost() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(redraw);
    return () => void listeners.delete(redraw);
  }, []);
  return <>{current}</>;
}

/** Shows this bar under the page while the component is on screen (null: none). */
export function useFooter(node: ReactNode) {
  useEffect(() => set(node));
  useEffect(() => () => set(null), []);
}
