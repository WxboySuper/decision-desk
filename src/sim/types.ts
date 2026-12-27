export type Party = 'D' | 'R' | 'I' | 'L' | 'G' | 'O';
export type Kind = 'PRES' | 'PRES_CD' | 'SEN' | 'HOU' | 'GOV';
export type Assist = 'rookie' | 'analyst' | 'veteran';
export type Difficulty = 'calm' | 'normal' | 'wild' | 'chaos';
/** A difficulty a player can pick. `random` is resolved from the seed (see random-night.ts) and stays hidden until the report. */
export type DifficultyChoice = Difficulty | 'random';
export interface SituationModifier { id: string; label: string; detail: string }

export interface Candidate {
  /** Stable identity and display color for contenders within the same party. */
  id?: string;
  color?: string;
  portraitId?: string;
  /** Fictional primary coalition, shared by every state in the season. */
  primaryProfile?: { homeState: string; coalition: string; regionStrength?: Record<string, number>; urbanLean?: number };
  /** Running mate supplied by a cycle handoff. */
  vpName?: string;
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
  /** Desk-visible electorate proxies and estimated candidate support by reporting type. */
  primary?: { version: 2 | 3 | 4; electorate: { urban: number; partyShare: number }; priorByType: number[][] };
  name: string;
  /** County FIPS code, including the county portion in a House district; used by maps. */
  fips?: string;
  /** Real previous presidential results for this county: D-R margin in points [2016, 2020, 2024] (null = n/a). */
  history?: [number | null, number | null, number | null];
  /** Public county covariates used by the v4 truth generator and available to the desk. */
  basis?: number[];
  /** Desk's estimate of final votes (imperfect). */
  expected: number;
  /** V4 prior-known number of scheduled reports; truth can change their order and timing. */
  plannedBatchCount?: number;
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
  /** Public sponsor disclosure, when a campaign or aligned group paid for the poll. */
  sponsor?: 'D' | 'R';
  daysOut: number;
  n: number;
  pop: 'LV' | 'RV' | 'A';
  shares: number[]; // by candidate, includes undecided normalised out
  undecided: number;
}

export interface ModelOut {
  /** Primary v2's estimated final count for every contender, using reported evidence only. */
  projectedVotes?: number[];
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
  /** V4 confidence that the modeled leader can be called. */
  callConfidence?: number;
  /** V4 probability the current leader wins. */
  pLeader?: number;
  /** Inputs used by the v4 desk model, in points except shares/counts. */
  reasons?: {
    shareCounted: number;
    surprise: number;
    readingBWeight: number;
    forecastMargin: number;
    remainingVotes: number;
    volatility: number;
    electionDayShareCounted?: number;
    electionDayNeed?: number;
    disagreementCap?: number;
    confidenceCeiling?: number;
    /** Extra remaining-vote uncertainty when early ballots dominate and election-day returns are sparse. */
    earlyVoteRisk?: number;
    /** Extra remaining-vote uncertainty when the projected leader's margin is narrow. */
    closeLeadRisk?: number;
    primary?: {
      delegateViability: number[];
      projectedDelegates: number[];
    };
  };
  /** Five outstanding reporting units with the largest modeled variance share. */
  blocks?: { name: string; expectedVotes: number; leanMid: number; varianceShare: number }[];
}

/** One batch of votes as it was reported (what the desk sees arrive). */
export interface Drop {
  t: number; // sim minutes
  unit: number; // index into Contest.units
  type: 0 | 1 | 2; // 0 early/mail, 1 election day, 2 late/provisional
  votes: number[]; // by candidate
}

export interface Contest {
  /** Simplified, simulated primary rules; not an official party calendar. */
  primary?: { version?: 1 | 2 | 3 | 4 | 5; date: string; delegates: number; allocation: 'proportional' | 'winner-take-all'; threshold: number; downBallot?: true; downBallotParty?: 'D' | 'R'; downBallotContestId?: string; cycle?: { party: 'D' | 'R'; format: 'primary' | 'caucus'; territory: boolean; rule: import('./cycle-rules').DelegateRule; districtWeights?: import('./cycle-rules').DistrictWeights[]; cluster: number } };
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
  /** V4 pre-election forecast, in D-R points. */
  forecast?: { margin: number; sd: number; volatility: number };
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
  /** V4 truth-side situation tags, for the after-night reveal only. */
  modifiers?: SituationModifier[];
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
  rivalCalls: ({ t: number; cand: number; confidence?: number; confidenceModel?: number; confidencePrior?: number } | null)[];
  rivalPending: ({ t: number; cand: number; confidence?: number; confidenceModel?: number; confidencePrior?: number } | null)[];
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

/** Optional display names for the two major-party presidential nominees. */
export type PresidentialCandidateNames = Partial<Record<'D' | 'R', string>>;

import type { ObserverOptions, StationSpec } from './observer-types';

export interface PrimaryOptions {
  version: 1 | 2 | 3;
  party: 'D' | 'R';
  candidates: string[];
}

export interface Scenario {
  observer?: { station: StationSpec; reckless: boolean; stationMode?: 'ai' | 'human' };
  cycleSeason?: { version: 1; seed: string; parties: ('D' | 'R')[]; calendar: import('./cycle-calendar').CycleCalendar; pools: Record<'D' | 'R', import('./cycle-rules').PartyPools>; rosters: Record<'D' | 'R', Candidate[]>; events: import('./cycle-dynamics').CampaignEvent[]; newsLevel: import('./cycle-dynamics').NewsLevel; conventions: Record<'D' | 'R', import('./cycle-convention').ConventionResult>; handoff: import('./cycle-handoff').CycleHandoff; generalSeed: string; downBallot?: import('./cycle-downballot').DownBallotPrimaries };
  primary?: { config: PrimaryOptions; startDate: string; totalDelegates: number; needed: number };
  /** Versioned generation preserves the race layout and random stream of older saves. */
  generationVersion?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  shakeup?: {
    version: 1;
    flavor: 'spoiler' | 'deadlock' | 'plurality' | 'majority';
    candidates: { index: number; party: Party; name: string; homeState: string; strongholds: string[] }[];
    summary: string;
    downBallot: string[];
  };
  /** V4/V5 scenario difficulty. Older and omitted settings behave as normal. */
  difficulty?: Difficulty;
  /** Settings the player left on Random. The sim resolved them from the seed; the UI shows Random until the report. */
  randomized?: { difficulty?: true; desk?: true };
  /** V4 after-night summary of active truth-side situation modifiers. */
  modifiers?: SituationModifier[];
  /** Missing/1 preserves legacy House reporting units; 2 uses counties within each district. */
  houseGeographyVersion?: 1 | 2 | 3;
  /** V4 post-game reveal. */
  lab?: { version: 4; storylines: string[]; storylineDetails?: { kind: string; states: string[]; magnitude: number; description: string; units?: string[] }[]; slowCountStates?: string[]; downBallotSlowCountStates?: string[]; forecastMood: number; natShock: number; regionalShocks: Record<string, number>; truthNat: number; structureStrength?: number; priorModeRegime?: string; modeRegime?: string; regimeSurprise?: boolean };
  presidentialCandidates?: PresidentialCandidateNames;
  /** Nominee and running-mate context carried from a nomination cycle. */
  cycle?: { seed: string; nominees: Record<'D' | 'R', { name: string; homeState: string; coalition: string; regionStrength: Record<string, number>; urbanLean: number; momentum: number; delegateShare: number; bruising: number; color?: string; portraitId?: string }>; vps: Record<'D' | 'R', { name: string; homeState: string; effect: number }> };
  playMode: PlayMode;
  /** Length of one turn in sim minutes (turn mode). */
  turnMinutes: number;
  seed: string;
  env: Env;
  contests: Contest[];
  rivals: Rival[];
  senBase: SenateBase;
  modes: { pres: boolean; sen: boolean; hou: boolean; gov?: boolean };
  network: string;
  assist: Assist;
  endT: number;
}

/** Full election cycle: primaries (one or both parties), conventions, then the general election night. */
export interface CycleOptions {
  version: 1;
  parties: ('D' | 'R')[];
  /** How much campaign news the desk wire shows. Never changes any result. */
  newsLevel: 'minimal' | 'normal' | 'rich';
}

export interface SetupOptions {
  observer?: ObserverOptions;
  primary?: PrimaryOptions;
  /** Present for a full election cycle; the general-election settings on this object apply to the November night. */
  cycle?: CycleOptions;
  /** Omit for the current generator. Version 1 is retained only for original saved games. */
  generationVersion?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Independent of desk assist. Used by generation versions 4 and 5. Missing means normal. `random` is resolved from the seed. */
  difficulty?: DifficultyChoice;
  /** Missing/1 preserves legacy House reporting units; new games explicitly request 2. */
  houseGeographyVersion?: 1 | 2 | 3;
  /** Test hook; affects only the v4 truth stream. */
  labTruthSalt?: string;
  presidentialCandidates?: PresidentialCandidateNames;
  /** Multiplayer: names of the OTHER human networks (placed first in scenario.rivals). */
  humanRivals?: string[];
  /** How many AI networks (default 3; multiplayer uses 2). */
  aiRivalCount?: number;
  playMode?: PlayMode;
  turnMinutes?: number;
  seed: string;
  modes: { pres: boolean; sen: boolean; hou: boolean; gov?: boolean };
  network: string;
  assist: Assist;
}

/** Input/staging marker only. A status declaration is never a winner Call. */
export const TOO_CLOSE_CALL = -1;

export interface TooCloseCall {
  contestId: string;
  t: number;
  pctIn: number;
  total: number;
  votes: number[];
}

export interface Call {
  contestId: string;
  cand: number;
  t: number;
  pctIn: number;
  verdict: 'pending' | 'confirmed' | 'miscall' | 'retracted';
  points: number; // final once verdict != pending
  /** Effective scoring confidence at call time (model score or pre-election decidedness, whichever is higher). */
  confidence?: number;
  /** Model component of confidence, with the no-vote floor removed. Missing on older saves. */
  confidenceModel?: number;
  /** Pre-election decidedness from the v4 forecast. Missing on older saves. */
  confidencePrior?: number;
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
  needed: number; // 270 / 218 / 50 or 51; 0 for governor races (no national majority)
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
  /** Non-winning declarations made by rival desks during the completed turn. */
  rivalTooClose?: { contestId: string; rival: number }[];
  /** contests whose desk model first reached the callable threshold during the advance */
  newlyReady: string[];
  batches: number;
  firstVotes: string[];
}

/** JSON-serializable engine state (Game.snapshot / Game.restore). Treat as opaque outside the engine. */
export type GameSnapshot = { v: number } & Record<string, unknown>;
