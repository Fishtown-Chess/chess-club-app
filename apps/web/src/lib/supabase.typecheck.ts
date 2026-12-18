// Compile-time checks only. Nothing imports this file and nothing calls this function;
// `pnpm typecheck` reads it. Each @ts-expect-error line is a mistake the compiler has to catch.
// If the client ever loses its Database type, those lines stop being errors and typecheck fails.
import type { getSupabase } from "./supabase";

export async function typedClientRejectsMisspellings(db: ReturnType<typeof getSupabase>) {
  // Spelled right: compiles, and the result has the column's type.
  const profile = await db.from("profiles").select("display_name").eq("id", "").maybeSingle();
  const displayName: string | undefined = profile.data?.display_name;

  // @ts-expect-error "profile" is not a table
  void db.from("profile");

  const misspelled = await db.from("profiles").select("dispay_name").maybeSingle();
  // @ts-expect-error selecting a column that does not exist leaves nothing to read
  void misspelled.data?.dispay_name;

  // @ts-expect-error "idd" is not a column to filter on
  void db.from("profiles").select("display_name").eq("idd", "");

  // @ts-expect-error "display_nam" is not a column to write
  void db.from("profiles").update({ display_nam: "" });

  return displayName;
}
