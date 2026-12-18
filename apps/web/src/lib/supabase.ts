import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readConfig } from "./config";
import type { Database } from "./database.types";

let client: SupabaseClient<Database> | undefined;

/**
 * The one Supabase client for the app, created on first use so a build or page without
 * Supabase settings still loads. Tests mock this module rather than calling it.
 * Table and column names are checked against database.types.ts, which `pnpm db:types`
 * generates from the local database; regenerate it after every migration.
 */
export function getSupabase(): SupabaseClient<Database> {
  if (!client) {
    const { supabaseUrl, supabaseAnonKey } = readConfig(import.meta.env);
    client = createClient<Database>(supabaseUrl, supabaseAnonKey);
  }
  return client;
}
