import { readConfig } from '../src/api/config';

const good = { VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon', VITE_API_BASE_URL: 'https://api.example.com' };

describe('readConfig', () => {
  it('accepts a complete setup', () => {
    expect(readConfig(good).config).toEqual({ supabaseUrl: good.VITE_SUPABASE_URL, supabaseAnonKey: 'anon', apiBaseUrl: good.VITE_API_BASE_URL });
  });

  it('says what is missing', () => {
    const { config, problems } = readConfig({});
    expect(config).toBeUndefined();
    expect(problems).toHaveLength(3);
    expect(problems.join(' ')).toContain('VITE_SUPABASE_URL');
  });

  it('allows plain http only for localhost', () => {
    expect(readConfig({ ...good, VITE_API_BASE_URL: 'http://localhost:8080' }).config).toBeDefined();
    expect(readConfig({ ...good, VITE_SUPABASE_URL: 'http://127.0.0.1:54399' }).config).toBeDefined();
    const bad = readConfig({ ...good, VITE_API_BASE_URL: 'http://api.example.com' });
    expect(bad.config).toBeUndefined();
    expect(bad.problems[0]).toContain('https://');
  });

  it('rejects things that are not addresses', () => {
    expect(readConfig({ ...good, VITE_API_BASE_URL: 'not a url' }).problems[0]).toContain('not a valid address');
  });
});
