import "@testing-library/jest-dom/vitest";
import { setClub } from "./club/club";
import { DEMO_CLUB } from "./demo/club";
import { DEFAULT_WORDING } from "./wording/defaults";
import { setWording } from "./wording/wording";

// Every screen and helper is tested as the demo's club: its name, its address and its clock, which
// main.tsx sets before anything is drawn. A test of another club sets its own and puts this back.
setClub(DEMO_CLUB);

// And on the core's own wording, whether or not a club's files are in the checkout, so these tests say
// the same thing in the club's repository and in the public one. A club's words are tested beside
// them, in club/wording.
setWording(DEFAULT_WORDING);

// The screens App.tsx loads only when they are opened, loaded once here, so a test that
// renders one through the whole app finds it as soon as the render settles, as before they were lazy.
await Promise.all([
  import("./routes/organize/Organize"),
  import("./routes/organize/NightForm"),
  import("./routes/organize/SeasonForm"),
  import("./routes/organize/OrganizeNight"),
  import("./routes/organize/Feedback"),
  import("./routes/organize/CameBack"),
  import("./routes/organize/FlagConcern"),
  import("./door/DoorSheet"),
  import("./routes/admin/People"),
  import("./routes/BigScreen"),
]);
