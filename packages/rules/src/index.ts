/**
 * @fscc/rules: the rules of play, as pure functions.
 *
 * No React, no Supabase, no DOM. Runs in a Supabase Edge Function (Deno) and
 * in the browser. Every export is deterministic and unit tested.
 */
export type { EventFormat } from "./types.ts";

export {
  DEFAULT_SWISS_ROUNDS,
  isAccelerated,
  MAX_SWISS_ROUNDS,
  MAX_TIME_CONTROL_MINUTES,
  MAX_TIME_CONTROL_INCREMENT,
  RATED_MINUTES_MIN,
  RATED_MINUTES_MAX,
  timeControlFit,
} from "./swiss/settings.ts";

export { timeOddsFor } from "./time-odds.ts";

export { pairCasualNight, seatLateArrivals } from "./casual.ts";

export {
  FIND_GAP_MS,
  NO_SHOW_WINDOW_MS,
  OWN_LEAVE_WINDOW_MS,
  SAY_IN_USE_LIMIT,
  SAY_NOBODY_LIMIT,
  SAY_WINDOW_MS,
  changeBoards,
  closeRoom,
  endGame,
  findMeAGame,
  freeBoard,
  freeBoards,
  lastOpponent,
  leaveRoom,
  markInUse,
  saidInUseEnough,
  saidNobodyEnough,
  sayGameOnHere,
  sayNobody,
  seatWith,
  settleRoom,
  startRoom,
  stopLooking,
  tooSoonToEnd,
  whereIs,
  type CasualRoom,
  type RoomGame,
  type RoomWait,
  type Whereabouts,
} from "./casual-room.ts";

export {
  TAKE_BACK_WINDOW_MS,
  organizerTap,
  playerTap,
  takeBack,
  type OrganizerTap,
  type PlayerTap,
  type TapRefusal,
  type Tapped,
} from "./casual-taps.ts";

export {
  endOfNightCard,
  whoIsComing,
  type EndOfNightCard,
  type NextNightPlace,
  type Opponent,
} from "./end-of-night.ts";

export {
  FUNCTION_ERROR_CODES,
  pairingRefusedMessage,
  type CasualNightAnswer,
  type CheckInAnswer,
  type CloseLadderNightAnswer,
  type FunctionErrorCode,
  type LadderNightStatus,
  type LadderPositionView,
  type LadderQuadView,
  type LadderResultView,
  type NextRoundAfterWrite,
  type NightPairingStatus,
  type NightSectionStatus,
  type LeagueAnswer,
  type PeopleAnswer,
  type SeasonAnswer,
  type ReportResultAnswer,
  type RoundTapAnswer,
  type SaveNightAnswer,
  type SeatQuadsAnswer,
  type SendEmailsAnswer,
  type SettleResultAnswer,
  type SignUpAnswer,
  type UnseatQuadsAnswer,
  type NightStatusAnswer,
} from "./functions.ts";

export { perGamePointsFor, type PerGamePoints } from "./season.ts";

export {
  ladderBoards,
  ladderSeatingReadiness,
  seatLadderNight,
  type LadderBoard,
  type LadderSeating,
  type LadderSeatingBlocker,
} from "./ladder/seating.ts";

export {
  closeLadderNight,
  ladderClosingReadiness,
  ladderQuadTables,
  type ClosedLadderNight,
  type LadderClosingBlocker,
  type LadderGameStatus,
  type LadderNightGame,
  type LadderNightResult,
  type LadderPosition,
  type LadderQuadSeats,
  type LadderQuadTable,
} from "./ladder/closing.ts";

export {
  ACCELERATED_ROUNDS,
  isPlayedResult,
  pairSwissRound,
  swissPoints,
  SwissPairingError,
  type SwissPlayer,
  type SwissResult,
  type SwissRound,
} from "./swiss/pairing.ts";

export { pairNightRound, roundRobinStatus, type RoundPairing, type RoundRobinStatus } from "./swiss/round-robin.ts";

export {
  DEFAULT_SPLIT_RATING,
  nightSections,
  pairSection,
  pairSectionedRound,
  placeInSections,
  sectionedNightResults,
  sectionFor,
  splitRating,
  SPLIT_RATING_MAX,
  SPLIT_RATING_MIN,
  type NightSection,
  type SectionNightResult,
  type SectionPairings,
} from "./swiss/sections.ts";

export { byeRefusal, byeRoundsOpen, type ByeRefusal, type ByeRequest } from "./swiss/byes.ts";

export {
  closingReadiness,
  pairingReadiness,
  plannedRounds,
  unfinishedGames,
  type ClosingBlocker,
  type ClosingInput,
  type NightGameStatus,
  type NightLifecycle,
  type PairingBlocker,
  type ReportStatus,
  type UnfinishedGames,
} from "./swiss/readiness.ts";

export { swissNightResults, swissStandings, type SwissNightResult, type SwissRoundOutcome } from "./swiss/standings.ts";

export {
  isProvisional,
  rateGame,
  shownRating,
  DEFAULT_INITIAL_RATING,
  INITIAL_DEVIATION,
  INITIAL_VOLATILITY,
  SEEDED_DEVIATION,
  type ClubRating,
} from "./glicko2.ts";

export { clubDomain, type Club } from "./club.ts";

export {
  FEED_REFRESH,
  calendarDetails,
  calendarFeed,
  calendarPlace,
  clockTime,
  describeNight,
  timeControlText,
  escapeText,
  foldLine,
  googleCalendarUrl,
  icsFileName,
  longDay,
  nightEnds,
  nightIcs,
  nightLink,
  swissNightMinutes,
  utcStamp,
  type CalendarNight,
} from "./calendar.ts";

export {
  cancelledEmail,
  escapeHtml,
  movedEmail,
  movedInEmail,
  nightWhen,
  reminderEmail,
  seasonEmail,
  signupEmail,
  type CalendarEmail,
  type EmailLinks,
  type NightEmailLinks,
  type SeasonEmailLinks,
  type SignupPlace,
} from "./calendar-email.ts";

export {
  NEMESIS_MIN_DECIDED,
  RATING_GAIN_MIN_GAMES,
  seasonAwards,
  seasonPodium,
  type AwardGame,
  type PodiumPlace,
  type SeasonAwards,
} from "./season-awards.ts";
