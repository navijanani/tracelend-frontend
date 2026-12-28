export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  apiBaseUrl: string;
}

/** Reads and checks the build-time settings. Returns the problems so the app can explain them on screen. */
export function readConfig(env: Record<string, string | undefined> = import.meta.env): {
  config?: AppConfig;
  problems: string[];
} {
  const problems: string[] = [];
  const supabaseUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const apiBaseUrl = (env.VITE_API_BASE_URL ?? '').trim();
  if (!supabaseUrl) problems.push('VITE_SUPABASE_URL is missing.');
  if (!supabaseAnonKey) problems.push('VITE_SUPABASE_ANON_KEY is missing.');
  if (!apiBaseUrl) problems.push('VITE_API_BASE_URL is missing.');
  for (const [name, value] of [
    ['VITE_SUPABASE_URL', supabaseUrl],
    ['VITE_API_BASE_URL', apiBaseUrl],
  ] as const) {
    if (!value) continue;
    try {
      const u = new URL(value);
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
        problems.push(`${name} must start with https:// (http:// is only allowed for localhost).`);
      }
    } catch {
      problems.push(`${name} is not a valid address.`);
    }
  }
  if (problems.length > 0) return { problems };
  return { config: { supabaseUrl, supabaseAnonKey, apiBaseUrl }, problems };
}
