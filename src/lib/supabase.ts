import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
} from "@/lib/env";

let secretClient: SupabaseClient | null = null;
let publishableClient: SupabaseClient | null = null;

function createSupabaseClient(key: string): SupabaseClient {
  return createClient(getSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Privileged server client. Uses SUPABASE_SECRET_KEY and bypasses RLS. */
export function getSupabase(): SupabaseClient {
  if (secretClient) return secretClient;
  secretClient = createSupabaseClient(getSupabaseSecretKey());
  return secretClient;
}

/** Public client. Uses SUPABASE_PUBLISHABLE_KEY and is governed by RLS. */
export function getSupabasePublic(): SupabaseClient {
  if (publishableClient) return publishableClient;
  publishableClient = createSupabaseClient(getSupabasePublishableKey());
  return publishableClient;
}
