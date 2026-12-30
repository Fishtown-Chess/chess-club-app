// The menu on a phone: one button with three lines at the end of the header,
// and a sheet from the bottom of the screen with every destination as a row. A laptop has room for
// the links in a row and shows those instead (see the header in App.tsx, and .menu-button in
// styles.css): this button is display: none there.
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { Role } from "../auth/roles";
import { Icon } from "../lib/Icon";
import { initialsOf } from "../lib/initials";
import { SheetLayer } from "../lib/Sheet";
import { menuRows, onProfile, PROFILE_DETAIL, PROFILE_PATH, RUNNING_LABEL, type MenuRow } from "./menu";

/** From this width up the header shows its links in a row and the button is gone, as styles.css has it. */
const WIDE = "(min-width: 900px)";

interface Props {
  /** The player's name, for the first row. */
  name: string;
  roles: readonly Role[];
  /** The player hasn't said whether they're coming: the button and the Meetup row carry the dot. */
  notOnList: boolean;
  /** The club has written posts, so the rows have Blog. */
  hasBlog?: boolean;
}

/** Three lines, 24px, in the page's own colour. For the eye: the button's name is in words. */
function ThreeLines() {
  return (
    <svg className="menu-lines" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <path d="M3 6h18M3 12h18M3 18h18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** One destination. The whole row is the link, and a tap closes the sheet, the page it is on included. */
function Row({ row, close }: { row: MenuRow; close: () => void }) {
  return (
    <li>
      <Link className="link-row menu-row" to={row.to} onClick={close} {...(row.current ? { "aria-current": "page" as const } : {})}>
        <Icon name={row.icon} className="menu-row-icon" />
        <span className="link-row-words">
          <span className="menu-row-name">
            {row.name}
            {/* The space keeps the name and the dot's label apart for a screen reader, as in the header. */}
            {row.waiting && (
              <>
                {" "}
                <span className="menu-dot" role="img" aria-label="Action needed" />
              </>
            )}
          </span>{" "}
          <span className="small muted">{row.detail}</span>
        </span>
        <span className="chevron" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Use in the header, for someone signed in who can go somewhere. */
export function Menu({ name, roles, notOnList, hasBlog = false }: Props) {
  const { pathname } = useLocation();
  // Open on the page it was opened on, and no other: the browser's own Back, or anything else that
  // changes the page, closes the sheet with it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => setOpenOn(null);

  // Turned on its side, or dragged wide, the screen has the links in a row: the sheet goes with its button.
  useEffect(() => {
    if (!open || typeof window.matchMedia !== "function") return;
    const wide = window.matchMedia(WIDE);
    const onChange = () => {
      if (wide.matches) setOpenOn(null);
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [open]);

  const rows = menuRows({ roles, pathname, notOnList, hasBlog });
  return (
    <>
      <button type="button" className="menu-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpenOn(pathname)}>
        <ThreeLines />
        <span className="visually-hidden">Menu</span>
        {/* As on the Meetup link it replaces: read "Menu Action needed", and red for the eye. */}
        {notOnList && (
          <>
            {" "}
            <span className="nav-dot" role="img" aria-label="Action needed" />
          </>
        )}
      </button>
      {open && (
        <SheetLayer role="dialog" label="Menu" className="menu-sheet" first={heading} onBack={close}>
          {/* Out of sight: it takes the keyboard when the sheet opens, so a screen reader starts at the top. */}
          <h2 className="visually-hidden" tabIndex={-1} ref={heading}>
            Menu
          </h2>
          <nav aria-label="Main" className="menu">
            <Link className="link-row menu-row menu-who" to={PROFILE_PATH} onClick={close} {...(onProfile(pathname) ? { "aria-current": "page" as const } : {})}>
              <span className="who-circle" aria-hidden="true">
                {initialsOf(name)}
              </span>
              <span className="link-row-words">
                <span className="menu-row-name">{name}</span> <span className="small muted">{PROFILE_DETAIL}</span>
              </span>
              <span className="chevron" aria-hidden="true" />
            </Link>
            <ul className="menu-rows">
              {rows.mine.map((row) => (
                <Row key={row.to} row={row} close={close} />
              ))}
            </ul>
            {rows.running.length > 0 && (
              <>
                <h3 className="label menu-label" id="menu-running">
                  {RUNNING_LABEL}
                </h3>
                <ul className="menu-rows" aria-labelledby="menu-running">
                  {rows.running.map((row) => (
                    <Row key={row.to} row={row} close={close} />
                  ))}
                </ul>
              </>
            )}
          </nav>
          <button type="button" className="button button-quiet" onClick={close}>
            Close
          </button>
        </SheetLayer>
      )}
    </>
  );
}
