/** Browser storage can be missing or blocked. Every read and write is allowed to fail quietly. */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // nothing to do
  }
}

export const LAST_PROJECT_KEY = 'tracelens.lastProject';
export const THEME_KEY = 'tracelens.theme';
