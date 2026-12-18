// "On this page": the sections of a long page of reading, as links, folded
// behind one row under the page's first lines. "What we keep about you" is some thirteen screens
// of a phone, and had no way in but scrolling. The list is read from the page it is on, each
// section's heading and its id, so a page that gains a section gains a link. A page with only a
// few sections gets nothing: it is short enough to scroll.
import { useEffect, useRef, useState } from "react";

/** A page with fewer sections than this has no list. */
const FEWEST = 4;

interface Part {
  id: string;
  title: string;
}

export function OnThisPage() {
  const here = useRef<HTMLDivElement>(null);
  const [parts, setParts] = useState<readonly Part[]>([]);
  useEffect(() => {
    const page = here.current?.closest("article");
    if (!page) return;
    const headings = Array.from(page.querySelectorAll<HTMLElement>("h2[id]"));
    setParts(headings.map((heading) => ({ id: heading.id, title: heading.textContent?.trim() ?? "" })).filter((part) => part.title !== ""));
  }, []);
  return (
    <div ref={here} className="on-this-page">
      {parts.length >= FEWEST && (
        <details className="earlier">
          <summary className="label">On this page</summary>
          <nav aria-label="On this page">
            <ul>
              {parts.map((part) => (
                <li key={part.id}>
                  <a href={`#${part.id}`}>{part.title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </details>
      )}
    </div>
  );
}
