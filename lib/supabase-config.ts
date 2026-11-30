// Supabase client — kept alongside the Firebase client so either backend
// can be used via the `NEXT_PUBLIC_DB_BACKEND` env var.
// If you plan to only use Firebase you can leave the env vars unset.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? ''

let _client: SupabaseClient | null = null

/**
 * Lazily instantiate the Supabase client. Throws only when actually called
 * without env vars set, so that firebase-only deployments don't crash on
 * module load (unlike the old top-level `createClient(...)` call).
 */
export function getSupabase(): SupabaseClient {
  if (_client) return _client
  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Supabase backend requested but NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_KEY are not set.'
    )
  }
  _client = createClient(supabaseUrl, supabaseKey)
  return _client
}

/**
 * @deprecated prefer `getSupabase()` — kept as a lazy proxy for backward compat
 * with files that still do `import { supabase } from "./supabase-config"`.
 */
export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getSupabase() as unknown as Record<PropertyKey, unknown>
    const value = client[prop]
    return typeof value === 'function' ? (value as Function).bind(client) : value
  },
})
