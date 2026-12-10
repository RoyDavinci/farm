import { useEffect, useState } from 'react';

/**
 * Whether Home shows its search page (phones). The header's search icon opens it from any tab;
 * Home keeps it open until Back.
 */
let open = false;
const listeners = new Set<() => void>();

export function setSearchOpen(value: boolean) {
  open = value;
  listeners.forEach((l) => l());
}

export function useSearchOpen() {
  const [value, setValue] = useState(open);
  useEffect(() => {
    const update = () => setValue(open);
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);
  return value;
}
