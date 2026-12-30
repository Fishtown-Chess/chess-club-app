// The app's icons: about two dozen line icons from Lucide, each named here for
// what it stands for in the app, so a screen asks for "venue" and not for a map pin. An icon is for
// the eye only: it is hidden from a screen reader, and whatever it sits beside says the same in
// words. In navigation an icon always has its label. The one icon with no word in sight is "Look
// again" on the freshness line, whose words are there for a screen reader and on
// hover. To add one, add a line here.
import {
  BookOpen,
  Calendar,
  CalendarPlus,
  ChartNoAxesColumn,
  Check,
  CircleHelp,
  ClipboardCheck,
  Clock,
  Ellipsis,
  Flag,
  Grid2x2,
  History,
  Info,
  LogOut,
  MapPin,
  MessageSquare,
  Monitor,
  Newspaper,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Shield,
  TriangleAlert,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";

const ICONS = {
  /** The Meetup screen, and what a night plays: a board. */
  meetup: Grid2x2,
  season: ChartNoAxesColumn,
  roster: Users,
  you: User,
  organize: ClipboardCheck,
  people: Shield,
  date: Calendar,
  time: Clock,
  venue: MapPin,
  calendar: CalendarPlus,
  history: History,
  more: Ellipsis,
  search: Search,
  check: Check,
  info: Info,
  help: CircleHelp,
  close: X,
  alert: TriangleAlert,
  door: Printer,
  said: MessageSquare,
  cameBack: UserCheck,
  concern: Flag,
  bigScreen: Monitor,
  edit: Pencil,
  reading: BookOpen,
  /** The club's posts. */
  blog: Newspaper,
  signOut: LogOut,
  /** "Look again", on the line that says how fresh a screen is. */
  again: RefreshCw,
} as const;

export type IconName = keyof typeof ICONS;

/** One of the app's icons, 20px, drawn in the colour of the words beside it. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Drawn = ICONS[name];
  return <Drawn className={className ? `icon ${className}` : "icon"} aria-hidden="true" focusable="false" />;
}
