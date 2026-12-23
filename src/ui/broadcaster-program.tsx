import type { CSSProperties, ReactNode } from 'react';
import type { Game } from '../sim/engine';
import type { StationSpec } from '../sim/observer-types';
import type { BoardData, NightEvent } from './broadcast-graphics-types';
import type { PollClosing } from './election-bulletins';
import type { DirectorItem } from './observer-director';
import type { FeedItem, Shot, TransitionKind } from './broadcaster-types';
import type { NightOverState } from './broadcaster-finale';
import type { ChyronBanner } from './ObserverChyron';
import type { Line, TransitionPhase } from './BroadcasterParts';
import type { PrimaryParty } from './primary-party';
import { Broadcast } from './Broadcast';
import { BoardGraphic } from './BroadcastBoards';
import { CallGraphic } from './CallGraphic';
import { PrimaryBroadcast } from './PrimaryBroadcast';
import { delegateCountData } from './broadcast-graphics';
import { PrimaryNominationProjection, PrimaryRetractionGraphic, PrimaryStateProjection } from './PrimaryProjection';
import { PrimaryNightOpen } from './PrimaryNightOpen';
import { PrimaryRundown } from './ObserverPrimaryRundown';
import { PrimaryPartyContext } from './primary-party';
import { ObserverBatchCard } from './ObserverBatchCard';
import { ObserverClosing } from './ObserverClosing';
import { ObserverLeadIn } from './ObserverLeadIn';
import { ObserverChyron } from './ObserverChyron';
import { Balance, ObserverRundown, Race } from './ObserverRundown';
import { PresidentialProjection } from './PresidentialProjection';
import { EventCard } from './EventCards';
import { Ticker, ShotContext, TransitionOverlays, REVEAL_MS } from './BroadcasterParts';
import { BroadcasterFinale } from './BroadcasterFinale';
import { nextClosing } from './observer-rundown-slides';
import { readableInk } from './station-color';

export type LowerThird = { kind: 'auto' } | { kind: 'off' } | { kind: 'balance'; chamber: 'PRES' | 'SEN' | 'HOU' | 'GOV' } | { kind: 'race'; contestId: string };
export type AlertItem = Extract<FeedItem, { kind: 'rival' | 'tooClose' }>;
export type AirGraphic = DirectorItem | { id: string; kind: 'night'; date: string } | { id: string; kind: 'nomination'; party: 'D' | 'R'; index: number } | { id: string; kind: 'event'; event: NightEvent } | { id: string; kind: 'alert'; item: AlertItem } | { id: string; kind: 'closingCue'; closeT: number; states: PollClosing[]; mode: 'preview' | 'replay' };
export type ProgramStage = { phase: TransitionPhase; kind: TransitionKind };

const LABEL_OF: Record<'PRES' | 'SEN' | 'HOU' | 'GOV', string> = { PRES: 'PRESIDENT', SEN: 'SENATE', HOU: 'HOUSE', GOV: 'GOVERNORS' };

/** One broadcast picture inside the fixed 1600x900 frame: the on-air map/map board and everything layered on it. */
export function ShotPicture({ board, picture, page, shot, primarySeason, station, year, primaryParties }: {
  board: BoardData | null; picture: Game; page?: number; shot?: Shot | null; primarySeason: boolean;
  station: StationSpec; year: number; primaryParties: readonly ('D' | 'R')[];
}): ReactNode {
  // The program always carries the lower scroll bar (the ticker), so boards drop their station footer here.
  if (board) return <BoardGraphic board={board} station={station} year={year} page={page} bars />;
  if (!primarySeason) return <Broadcast game={picture} clean />;
  const contest = shot?.kind === 'race' ? picture.byId.get(shot.contestId) : undefined;
  // The delegate count airs as a fitted board on the same frame as every other board; race shots keep their own graphic.
  if (shot?.kind === 'primary' || !contest) {
    const only = shot?.kind === 'primary' ? shot.party : undefined;
    return <BoardGraphic board={{ kind: 'delegateCount', data: delegateCountData(picture, only) }} station={station} year={year} bars />;
  }
  const party: PrimaryParty | undefined = contest.primary?.cycle?.party;
  return <PrimaryPartyContext.Provider value={party}>
    <PrimaryBroadcast game={picture} contest={contest} stateZoom={contest.state} onAir />
  </PrimaryPartyContext.Provider>;
}

export function LowerThirdView({ which, shot, picture, still, primarySeason }: {
  which: LowerThird; shot: Shot; picture: Game; still: boolean; primarySeason: boolean;
}): ReactNode {
  if (which.kind === 'off') return null;
  if (primarySeason) return <PrimaryRundown game={picture} featured={shot.kind === 'race' ? shot.contestId : undefined} />;
  if (which.kind === 'auto') return <ObserverRundown game={picture} featured={shot.kind === 'race' ? shot.contestId : undefined} still={still} />;
  const contest = which.kind === 'race' ? picture.byId.get(which.contestId) : undefined;
  const closing = nextClosing(picture);
  return <section className="observer-rundown" aria-label="Lower third"><div className="obr-slide" key={which.kind === 'race' ? which.contestId : which.chamber}>
    {which.kind === 'balance' && <Balance game={picture} chamber={which.chamber} label={`${LABEL_OF[which.chamber]} AT THIS HOUR`} />}
    {contest && <Race game={picture} contest={contest} winner={picture.calls.has(contest.id)} />}
  </div><div className="obr-clock">{closing ? <><b>POLL CLOSINGS</b><span><i>{closing.label}</i><em>{closing.mmss}</em></span></> : <><b>RACES CALLED</b><span><i>{picture.calls.size}</i><em>OF {picture.contests.length}</em></span></>}</div></section>;
}

/** A graphic playing over the picture. `duplicate` previews the host's picture with no live callbacks. */
export function OnAirGraphicView({ presented, game, air, station, primarySeason, leadIn, overlayHeld = false, duplicate = false, animationStartedAt = null, closingDelayMs = 0, onLeadInDone, onClosingDone, onGraphicDone }: {
  presented: AirGraphic | null; game: Game; air: Game; station: StationSpec; primarySeason: boolean;
  leadIn: boolean; overlayHeld?: boolean; duplicate?: boolean; animationStartedAt?: number | null;
  closingDelayMs?: number; onLeadInDone?: () => void; onClosingDone?: () => void; onGraphicDone?: () => void;
}): ReactNode {
  if (!presented) return null;
  const finish = duplicate ? undefined : onGraphicDone;
  const advance = !duplicate && !!onGraphicDone && !overlayHeld;
  if (leadIn && presented.kind !== 'event' && presented.kind !== 'alert' && presented.kind !== 'closingCue' && presented.kind !== 'night' && presented.kind !== 'nomination') {
    return <ObserverLeadIn key={`lead:${presented.id}`} game={air} item={presented} station={station.name} onDone={duplicate ? undefined : onLeadInDone} />;
  }
  switch (presented.kind) {
    case 'closing': case 'closingCue':
      return <ObserverClosing key={presented.id} game={game} closeT={presented.closeT} states={presented.states} advanceClock={presented.kind === 'closing' && advance} onDone={duplicate ? undefined : onClosingDone} startedAt={animationStartedAt} delayMs={closingDelayMs} />;
    case 'president':
      return <PresidentialProjection embedded game={air} announcement={presented.announcement} network={station.name} autoAdvance={advance} continueLabel="Continue →" onContinue={finish ?? (() => {})} />;
    case 'night':
      return <PrimaryNightOpen embedded key={presented.id} game={air} date={presented.date} onClose={finish ?? (() => {})} />;
    case 'nomination':
      return <PrimaryNominationProjection key={presented.id} game={air} index={presented.index} party={presented.party} onClose={finish ?? (() => {})} />;
    case 'call': case 'retraction':
      if (primarySeason && presented.kind === 'call') return <PrimaryStateProjection key={presented.id} game={air} call={{ id: presented.contestId, index: presented.cand, network: station.name }} auto={advance} next={finish ?? (() => {})} />;
      if (primarySeason && presented.kind === 'retraction') return <PrimaryRetractionGraphic key={presented.id} game={air} call={{ id: presented.contestId, index: presented.cand, network: station.name }} next={finish ?? (() => {})} />;
      // Keyed by the graphic, so each queued projection starts its own beats (and its sound) from the top.
      return <CallGraphic key={presented.id} embedded game={air} contestId={presented.contestId} displayCall={{ candidateIndex: presented.cand, network: station.name, incorrect: presented.kind === 'retraction' }} autoAdvance={advance} continueLabel="Continue →" onContinue={finish ?? (() => {})} />;
    case 'batch':
      return <ObserverBatchCard embedded game={air} contestIds={presented.contestIds} station={station.name} onDone={finish} />;
    case 'event':
      return <EventCard event={presented.event} game={air} station={station} holdMs={overlayHeld ? 2147000000 : 6500} onDone={finish} />;
    default:
      return null;
  }
}

export type ProgramPictureProps = {
  game: Game; air: Game; station: StationSpec; year: number; primarySeason: boolean; primaryParties: readonly ('D' | 'R')[];
  nightOver: NightOverState | null; program: Shot; programBoard: BoardData | null; page: number;
  stage: ProgramStage; presented: AirGraphic | null; leadIn: boolean; overlayHeld: boolean;
  lt: LowerThird; banners: ChyronBanner[]; crawlAuto: boolean; crawlLines: Line[]; headline: Line | null;
  /** Host wall-clock time when the active graphic/lead-in began; only the output window uses it to resume mid-animation. */
  animationStartedAt?: number | null;
  /** Control-room callbacks. Leaving them unset (the output window) keeps the host in charge of timing. */
  onLeadInDone?: () => void; onClosingDone?: () => void; onGraphicDone?: () => void;
};

/** The complete on-air broadcast frame (1600x900), shared by the control-room monitor and the output window. */
export function ProgramPicture({ game, air, station, year, primarySeason, primaryParties, nightOver, program, programBoard, page, stage, presented, leadIn, overlayHeld, lt, banners, crawlAuto, crawlLines, headline, animationStartedAt = null, onLeadInDone, onClosingDone, onGraphicDone }: ProgramPictureProps): ReactNode {
  const style = { '--station': station.color, '--station-accent': station.accent ?? station.color, '--station-ink': readableInk(station.color) } as CSSProperties;
  if (nightOver) return <div className="observer-app bcr-frame" style={style}><BroadcasterFinale game={game} station={station} result={nightOver} /></div>;
  return <ShotContext game={air} shot={program}>
    <div className="observer-app bcr-frame" style={style}>
      <main className={`main broadcast-main observer-main bcr-stage tx-${stage.kind} is-${stage.phase}`}>
        <div className="bcr-layer">
          <ShotPicture board={programBoard} picture={air} page={page} shot={program} primarySeason={primarySeason} station={station} year={year} primaryParties={primaryParties} />
          <OnAirGraphicView presented={presented} game={game} air={air} station={station} primarySeason={primarySeason} leadIn={leadIn} overlayHeld={overlayHeld} animationStartedAt={animationStartedAt} closingDelayMs={stage.phase === 'idle' ? 0 : REVEAL_MS[stage.kind]} onLeadInDone={onLeadInDone} onClosingDone={onClosingDone} onGraphicDone={onGraphicDone} />
        </div>
        {!presented && <ObserverChyron banners={banners} />}
        <TransitionOverlays phase={stage.phase} kind={stage.kind} station={station.name} />
      </main>
      <LowerThirdView which={lt} shot={program} picture={air} still={false} primarySeason={primarySeason} />
      <Ticker game={air} station={station.name} headline={headline} auto={crawlAuto} lines={crawlLines} />
    </div>
  </ShotContext>;
}
