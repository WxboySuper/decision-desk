export type Party = 'D' | 'R' | 'I' | 'L' | 'G' | 'O';
export type Kind = 'PRES' | 'PRES_CD' | 'SEN' | 'HOU';
export type Assist = 'rookie' | 'analyst' | 'veteran';

export interface Candidate {
  name: string;
  last: string;
  party: Party;
  incumbent?: boolean;
  /** For independents: which caucus they'd join. */
  caucus?: 'D' | 'R';
}

export interface Batch {
  t: number; // sim minutes since 6:00 PM ET election day
  type: 0 | 1 | 2; // 0 early/mail, 1 election day, 2 late/provisional
  votes: number[]; // by candidate
}

export interface Unit {
  name: string;
  /** County FIPS code (county units of PRES/SEN contests only); used by the map. */
  fips?: string;
  /** Real previous presidential results for this county: D-R margin in points [2016, 2020, 2024] (null = n/a). */
  history?: [number | null, number | null, number | null];
  /** Desk's estimate of final votes (imperfect). */
  expected: number;
  /** Desk's estimate of type shares [early, eday, late]. */
  expShare: [number, number, number];
  /** Prior ("last cycle") vote share by candidate. */
  prior: number[];
  /** Urbanity 0..1 (for display). */
  urban: number;
  batches: Batch[];
  // ---- runtime ----
  rep: number[];
  repT: number[][]; // [type][cand]
  done: number; // batches processed
  total: number; // reported total votes
}

export interface Poll {
  pollster: string;
  daysOut: number;
  n: number;
  pop: 'LV' | 'RV' | 'A';
  shares: number[]; // by candidate, includes undecided normalised out
  undecided: number;
}

export interface ModelOut {
  a: number; // lead candidate index in model
  b: number; // runner-up
  projMargin: number; // votes (a minus b), projected final
  projTotal: number;
  sd: number; // votes
  /** Probability candidate `a` wins if projMargin>0 else b; stored as prob that `winner` wins. */
  winner: number;
  p: number;
  remaining: number; // est. outstanding votes
  /** Share of remaining two-way vote the trailing candidate needs. */
  needs: number | null;
}

/** One batch of votes as it was reported (what the desk sees arrive). */
export interface Drop {
  t: number; // sim minutes
  unit: number; // index into Contest.units
  type: 0 | 1 | 2; // 0 early/mail, 1 election day, 2 late/provisional
  votes: number[]; // by candidate
}

export interface Contest {
  id: string;
  kind: Kind;
  state: string; // abbr
  stateName: string;
  label: string; // "Georgia" or "FL-07"
  title: string; // "Georgia — President"
  ev: number;
  closeT: number;
  cands: Candidate[];
  units: Unit[];
  unitWord: string;
  /** hidden truth */
  finalVotes: number[];
  winner: number;
  // desk knowledge
  priorState: number[]; // weighted prior shares by candidate
  shiftHat: [number, number, number]; // desk's belief of early/eday/late D-R tilt (fraction)
  /** Desk prior: sd of the statewide swing S (as share fraction, e.g. 0.03) for the top pair before any votes. */
  preSd: number;
  polls: Poll[];
  pollAvg: number[] | null;
  exit: { shares: number[]; n: number } | null;
  rating: 'Safe' | 'Likely' | 'Lean' | 'Toss-up';
  ratingParty: Party | null;
  preExpect: number[]; // expected shares before any votes (for ordering)
  weight: number; // scoring weight
  open: boolean;
  incumbentParty: Party | null;
  // ---- runtime ----
  votes: number[];
  total: number;
  unitsStarted: number;
  unitsDone: number;
  pctIn: number;
  model: ModelOut | null;
  hist: { t: number; m: number; pct: number }[];
  /** Most recent batches reported in this contest (capped), oldest first. Runtime only. */
  drops?: Drop[];
  dirty: boolean;
  started: boolean;
  rivalCalls: ({ t: number; cand: number } | null)[];
  rivalPending: ({ t: number; cand: number } | null)[];
  readyAlerted: boolean;
  firstAlerted: boolean;
}

export interface Rival {
  /** Human-controlled network (multiplayer): never auto-calls; calls arrive via Game.applyRemoteCalls. */
  human?: boolean;
  name: string;
  short: string;
  boldness: number; // threshold probability
  delay: number; // mean minutes lag
}

export interface Env {
  year: number;
  archetype: string;
  headline: string;
  nat: number;
  houseDelta: number;
  pollBias: number;
  exitBias: number;
  earlyShift: number;
  approval: number;
  incumbentParty: 'D' | 'R';
  indep: { on: boolean; name: string; home: string; share: number } | null;
  topIssues: { name: string; pct: number }[];
  nationalPoll: { d: number; r: number; other: number; generic: number };
}

export interface SenateBase {
  dHold: number;
  rHold: number;
  iHoldD: number; // independents caucusing D (holdover)
  iHoldR: number;
  up: number;
  vpParty: 'D' | 'R';
}

export type PlayMode = 'live' | 'turn';

export interface Scenario {
  playMode: PlayMode;
  /** Length of one turn in sim minutes (turn mode). */
  turnMinutes: number;
  seed: string;
  env: Env;
  contests: Contest[];
  rivals: Rival[];
  senBase: SenateBase;
  modes: { pres: boolean; sen: boolean; hou: boolean };
  network: string;
  assist: Assist;
  endT: number;
}

export interface SetupOptions {
  /** Multiplayer: names of the OTHER human networks (placed first in scenario.rivals). */
  humanRivals?: string[];
  /** How many AI networks (default 3; multiplayer uses 2). */
  aiRivalCount?: number;
  playMode?: PlayMode;
  turnMinutes?: number;
  seed: string;
  modes: { pres: boolean; sen: boolean; hou: boolean };
  network: string;
  assist: Assist;
}

export interface Call {
  contestId: string;
  cand: number;
  t: number;
  pctIn: number;
  verdict: 'pending' | 'confirmed' | 'miscall' | 'retracted';
  points: number; // final once verdict != pending
}

export interface Alert {
  id: number;
  t: number;
  kind: 'close' | 'first' | 'ready' | 'rival' | 'call' | 'verdict' | 'chamber' | 'flip' | 'info';
  text: string;
  contestId?: string;
  major: boolean;
}

export interface Tally {
  /** index 0=D, 1=R, 2=Other/Ind (Ind counted separately by caucus where noted) */
  called: [number, number, number];
  leading: [number, number, number]; // uncalled but currently leading
  needed: number; // 270 / 218 / 51
  total: number;
}

export interface ScoreSummary {
  points: number;
  correct: number;
  miscalls: number;
  retracted: number;
  pending: number;
  scoops: number;
  uncalled: number;
}

export interface TurnReport {
  turn: number; // the turn that just ended (1-based)
  fromT: number;
  toT: number;
  /** minutes of quiet time skipped because nothing was due to report */
  skipped: number;
  rivalCalls: { contestId: string; rival: number; cand: number }[];
  /** contests whose desk model first reached the callable threshold during the advance */
  newlyReady: string[];
  batches: number;
  firstVotes: string[];
}

/** JSON-serializable engine state (Game.snapshot / Game.restore). Treat as opaque outside the engine. */
export type GameSnapshot = { v: number } & Record<string, unknown>;
