// The member search organizers use on the check-in list and on "Flag a concern": a name typed in,
// "Find", and who came back, or that it couldn't look.
import { useState, type FormEvent } from "react";

/**
 * The search's state and its submit. `found` is null before the first search, the members found
 * (an empty list says nobody has that name), or "failed" when it could not look. A query under two
 * characters, or a search while one is under way, does nothing. `starting` runs just before a search
 * goes, for a screen that needs to note where the keyboard was.
 */
export function useMemberSearch<T>(search: ((query: string) => Promise<T[]>) | null) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<T[] | "failed" | null>(null);
  const [searching, setSearching] = useState(false);

  async function find(event: FormEvent, starting?: () => void) {
    event.preventDefault();
    if (!search || query.trim().length < 2 || searching) return;
    starting?.();
    setSearching(true);
    try {
      setFound(await search(query));
    } catch (error) {
      console.error("Could not look the member up", error);
      setFound("failed");
    }
    setSearching(false);
  }

  return { query, setQuery, found, setFound, searching, find };
}
