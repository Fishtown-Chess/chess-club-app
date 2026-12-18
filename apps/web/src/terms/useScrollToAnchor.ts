import { useEffect } from "react";
import { useLocation } from "react-router";

/**
 * Brings a link to one rule or term into view: /rules#no-outside-help, as the ban screen will send.
 * The page is drawn after the address arrives, so the browser cannot do it by itself.
 */
export function useScrollToAnchor(): void {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash.length < 2) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView?.({ block: "start" });
  }, [hash]);
}
