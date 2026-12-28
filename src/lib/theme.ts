import { useCallback, useEffect, useState } from 'react';
import { readStored, THEME_KEY, writeStored } from './storage';

export type ThemeChoice = 'system' | 'light' | 'dark';

function current(): ThemeChoice {
  const v = readStored(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function applyTheme(choice: ThemeChoice): void {
  if (choice === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = choice;
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(current);
  useEffect(() => applyTheme(choice), [choice]);
  const cycle = useCallback(() => {
    setChoice((c) => {
      const next: ThemeChoice = c === 'system' ? 'light' : c === 'light' ? 'dark' : 'system';
      writeStored(THEME_KEY, next === 'system' ? null : next);
      return next;
    });
  }, []);
  return { choice, cycle };
}
