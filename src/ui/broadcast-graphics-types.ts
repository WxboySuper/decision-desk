import type { PollsData } from './polls-board';
import type { SwingData } from './swing-data';
import type { Contest } from '../sim/types';

/** Shared contract for the night's information graphics (pure data; no React).
 *  Used by broadcaster mode (the producer fires them) and the observer broadcast (its director does).
 *
 *  Two families:
 *  - **Boards** are full-frame pictures that act like shots: preview, TAKE, cut, or loop them in the auto feed.
 *  - **Event cards** are one-off overlays fired from a notification (a flip, chamber control, a lead change…).
 *
 *  Every board/card reads the *on-air* game view (only calls that have aired), except where noted. */

export type Party = 'D' | 'R' | 'I';
export type Chamber = 'PRES' | 'SEN' | 'HOU' | 'GOV';
export type ContestKind = Contest['kind'];

// ── Night events (the notification inbox) ─────────────────────────────────────────────────────────────────────

/** flip: an aired call hands a seat to the other party. control: an aired call clinches a chamber (or 270).
 *  leadChange: the vote leader changes in a close race with real vote counted. upset: an incumbent (or the party
 *  that held the seat) trails with a real share counted. splitTicket: a state's aired calls split by party between
 *  President and Senate/governor. voteDrop: a big batch of votes lands in a key race (share counted jumps and/or the
 *  margin moves a lot). milestone: a night-level moment (all polls closed in a time zone, half the expected vote
 *  counted nationally, every race in a chamber called, the last polls closed). */
/** deskFlag: the AI desk starts watching a race (it newly marks it close race / long haul / projected flip / looks off);
 *  `detail` carries the desk's reason, `flag` the mark. */
export type NightEventKind = 'flip' | 'control' | 'leadChange' | 'upset' | 'splitTicket' | 'voteDrop' | 'milestone' | 'deskFlag';
/** The inbox's channels, so the producer can watch one stream at a time. */
export type FeedChannel = 'desk' | 'events' | 'votes' | 'polls';

export type NightEvent = {
  /** Stable for the same happening, so it is reported once (`flip:<contestId>`, `lead:<contestId>:<n>` …). */
  id: string;
  /** Sim minutes. */
  t: number;
  kind: NightEventKind;
  /** Short, broadcast-style: "REPUBLICAN PICKUP", "LEAD CHANGE", "DEMOCRATS WIN THE SENATE". */
  headline: string;
  /** One plain sentence: "Rivera (R) takes Georgia's Senate seat from the Democrats." */
  detail: string;
  contestId?: string;
  /** splitTicket: the races that split. */
  contestIds?: string[];
  chamber?: Chamber;
  /** flip/control: the gaining party. leadChange/upset: the party now leading. */
  party?: Party;
  /** flip/upset: the party that held the seat. leadChange: the party that led before. */
  fromParty?: Party;
  /** State postal code where relevant. */
  state?: string;
  /** voteDrop: share of the expected vote counted before and after, and the leader's margin (points) after. */
  pctBefore?: number; pctAfter?: number; marginAfter?: number;
  /** deskFlag: the desk mark that triggered it ('close' | 'long' | 'flip' | 'doubt'). */
  flag?: string;
};

/** What event detection remembers between scans. Plain JSON so it could be saved. */
export type EventTracker = {
  /** contestId → candidate index that led at the last scan. */
  leaders: Record<string, number>;
  /** contestId → number of lead changes reported so far. */
  leadChanges: Record<string, number>;
  /** contestId → share counted at the last scan (for vote drops). */
  pctIn: Record<string, number>;
  /** contestId → leader's margin in points at the last scan (for vote drops). */
  margins: Record<string, number>;
  /** Event ids already reported. */
  seen: string[];
};

/** `reported` can be a real zero. `pace` is null until some county (or part) has finished counting. */
export type TurnoutData = { rows: { state: string; stateName: string; pctIn: number; reported: number; expected: number;
  /** Votes in finished areas against what was expected there: 0.05 is five percent above. */ pace: number | null }[] };

// ── Boards ────────────────────────────────────────────────────────────────────────────────────────────────────

export type BoardKind = 'asWeStand' | 'presPath' | 'housePath' | 'primaryNight' | 'delegateCount' | 'pickups' | 'closest' | 'stillCounting' | 'comingUp' | 'justClosed' | 'topOfHour' | 'watchlist' | 'stateRoundup' | 'countyVote' | 'turnout' | 'voteType' | 'swingCounties' | 'swingStates' | 'polls' | 'voterMood';

export const BOARD_OFFICE_LABEL: Record<Chamber, string> = {
  PRES: 'President', SEN: 'Senate', GOV: 'Governor', HOU: 'House',
};

export type ChamberStanding = {
  chamber: Chamber;
  /** "PRESIDENT", "SENATE", "HOUSE", "GOVERNORS". */
  label: string;
  d: number; r: number; other: number;
  /** Electoral votes or seats needed for control (0 for governors). */
  needed: number;
  /** All electoral votes / seats in play for the chamber (governors: races on the ballot). */
  total: number;
  /** Races not yet called on air. */
  uncalled: number;
  /** The party that has clinched control on air, if any. */
  clinched: Party | null;
};

export type AsWeStandData = { t: number; chambers: ChamberStanding[]; callsAired: number; contests: number; pickups: { D: number; R: number } };

export type PathRace = { contestId: string; state: string; stateName: string; seats: number; leader: Party | null; votes: number; pollsClosed: boolean };
export type PathData = { standing: ChamberStanding; races: PathRace[]; hidden: number; houseLeads: { D: number; R: number; noVotes: number; tied: number } };

/** delegateCount: one candidate's awarded delegates and the estimate from unfinished states, in one party. */
export type DelegateCountRow = { index: number; name: string; last: string; delegates: number; estimated: number; wins: number };
export type DelegateCountParty = { party: 'D' | 'R'; needed: number; allocated: number; estimated: number; rows: DelegateCountRow[]; hidden: number };
export type DelegateCountData = { t: number; parties: DelegateCountParty[] };
/** primaryNight: one candidate's delegates in one party, against that party's delegates to win. */
export type PrimaryNightRow = { index: number; name: string; last: string; delegates: number; wins: number };
export type PrimaryNightParty = { party: 'D' | 'R'; needed: number; total: number; allocated: number; rows: PrimaryNightRow[]; hidden: number; complete: boolean };
/** primaryNight: a race on tonight's calendar. `leader` is the winner once called, else who leads the count. */
export type PrimaryNightState = { contestId: string; state: string; stateName: string; party: 'D' | 'R' | null; status: 'called' | 'leading' | 'toClose' | 'counting'; leader: string };
export type PrimaryNightData = { t: number; date: string; parties: PrimaryNightParty[]; states: PrimaryNightState[]; statesHidden: number };

export type PickupRow = { contestId: string; title: string; kind: ContestKind; state: string; from: Party; to: Party; winner: string; t: number };
/** Net seat change by chamber (Senate, House, governors) from the parties' point of view. */
export type PickupsData = { rows: PickupRow[]; net: Partial<Record<Chamber, { D: number; R: number }>> };

export type RaceRowCandidate = { name: string; last: string; party: Party; pct: number; votes: number };
export type RaceRow = { contestId: string; title: string; kind: ContestKind; state: string; leader: RaceRowCandidate; runnerUp: RaceRowCandidate | null; marginPct: number; pctIn: number; called: boolean;
  /** watchlist: the public on-air status. */ status?: string };
export type ClosestData = { rows: RaceRow[] };

export type CountingRow = RaceRow & { remainingVotes: number; requiredShare: number | null };
export type StillCountingData = { tonight?: boolean; primary?: boolean; nationalPctIn: number; rows: CountingRow[] };

export type ComingUpRace = { contestId: string; title: string; kind: ContestKind; label: string;
  /** Ballot names only: nothing about who the desk or model expects to win. */
  candidates: { name: string; last: string; party: Party; incumbent: boolean }[] };
export type ComingUpState = { state: string; stateName: string; ev: number; races: ComingUpRace[] };
export type ComingUpData = { day?: string; primaries?: number; closeT: number; states: ComingUpState[]; totalEv: number; presidentRaces: number; senateSeats: number; governorRaces: number; houseSeats: number } | null;
export type JustClosedData = { day?: string; primaries?: number; closeT: number; presidentRaces: number; houseSeats: number; states: { state: string; stateName: string; ev: number; houseSeats: number; races: { contestId: string; kind: ContestKind; status: string }[] }[]; totalEv: number; senateSeats: number; governorRaces: number; projectedAtClose: number } | null;

export type TopOfHourData = {
  primary?: boolean;
  fromT: number; toT: number;
  calls: { contestId: string; title: string; winner: string; party: Party; t: number }[];
  pickups: PickupRow[];
  chambers: ChamberStanding[];
  next: ComingUpData;
};

/** watchlist: the races the producer flagged in prep, as a results table. */
export type WatchlistData = { rows: RaceRow[] };
/** stateRoundup: every race in one state (President, Senate, governor, House) on one board. */
export type StateRoundupData = { state: string; stateName: string; pctIn: number; turnout?: number | null; expectedTurnout?: number | null; rows: RaceRow[] };

export type BoardData =
  | { kind: 'asWeStand'; data: AsWeStandData }
  | { kind: 'presPath' | 'housePath'; data: PathData }
  | { kind: 'primaryNight'; data: PrimaryNightData }
  | { kind: 'delegateCount'; data: DelegateCountData }
  | { kind: 'pickups'; data: PickupsData; office?: Chamber }
  | { kind: 'closest'; data: ClosestData; office?: Chamber }
  | { kind: 'stillCounting'; data: StillCountingData }
  | { kind: 'comingUp'; data: ComingUpData }
  | { kind: 'justClosed'; data: JustClosedData }
  | { kind: 'topOfHour'; data: TopOfHourData }
  | { kind: 'watchlist'; data: WatchlistData; office?: Chamber }
  | { kind: 'turnout'; data: TurnoutData }
  | { kind: 'countyVote'; data: { title: string; rows: { name: string; reported: number; remaining: number; mix: number[]; margin: number }[] } }
  | { kind: 'voteType'; data: VoteTypeData }
  | { kind: 'swingCounties'; data: SwingData }
  | { kind: 'swingStates'; data: SwingData }
  | { kind: 'polls'; data: PollsData }
  | { kind: 'voterMood'; data: { party: 'D' | 'R'; approval: number; issues: { name: string; pct: number }[] } }
  | { kind: 'stateRoundup'; data: StateRoundupData };

/** Reported votes by how they were cast. `splits` follows `names`; `share` is null until something is counted. */
export interface VoteTypeData {
  title: string;
  names: { name: string; party: Party }[];
  rows: { type: string; counted: number; share: number | null; expected: number | null; left: number; splits: number[] }[];
  note: string | null;
}

/** Graphics about one chosen race. */
export const RACE_BOARDS: ReadonlySet<BoardKind> = new Set<BoardKind>(['countyVote', 'voteType', 'swingCounties', 'polls']);

export const BOARD_LABEL: Record<BoardKind, string> = {
  asWeStand: 'As we stand', presPath: 'Presidential path to 270', housePath: 'House path to 218', primaryNight: 'Primary night', delegateCount: 'Delegate count', pickups: 'Pickups', closest: 'Closest races', stillCounting: 'Still counting', comingUp: 'Coming up', topOfHour: 'Top of the hour',
  justClosed: 'Just closed', watchlist: 'Races to watch', stateRoundup: 'State roundup', countyVote: 'Votes left by county', turnout: 'Turnout tracker', voteType: 'Early and Election Day vote', swingCounties: 'County swing since 2024', swingStates: 'State swing since 2024', polls: 'Polls against results', voterMood: 'What voters care about',
};

export function boardLabel(kind: BoardKind, office?: Chamber): string {
  const label = BOARD_LABEL[kind] ?? 'Removed graphic';
  return office ? `${label} · ${BOARD_OFFICE_LABEL[office]}` : label;
}
