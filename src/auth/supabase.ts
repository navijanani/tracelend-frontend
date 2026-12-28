import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../api/config';

/** Supabase is used for sign-in only. All data comes from the TraceLens API. */
export function createSupabase(config: AppConfig): SupabaseClient {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
}
