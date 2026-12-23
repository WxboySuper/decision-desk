import { useEffect, useRef, type CSSProperties } from 'react';
import type { Game } from '../sim/engine';
import type { Candidate, Contest, Party } from '../sim/types';
import type { NightEvent } from './broadcast-graphics-types';
import { Portrait } from './Broadcast';
import { fmtPct, kindLabel, partyColor, PARTY_NAME } from './format';

type Station = { name: string; color: string; accent?: string };
type EventCardProps = {
  event: NightEvent;
  game: Game;
  station: Station;
  onDone?: () => void;
  holdMs?: number;
};

const fullParty = (party: Party | undefined) => party ? PARTY_NAME[party].toUpperCase() : '';
const raceName = (contest: Contest) => `${contest.kind === 'HOU' || contest.kind === 'PRES_CD' ? contest.label : contest.stateName} · ${kindLabel(contest.kind)}`;

function currentLeader(contest: Contest): Candidate | undefined {
  const index = contest.votes.reduce((best, votes, i) => votes > (contest.votes[best] ?? -1) ? i : best, -1);
  return index >= 0 && contest.votes[index] > 0 ? contest.cands[index] : undefined;
}

function calledCandidate(game: Game, contest: Contest): Candidate | undefined {
  const call = game.calls.get(contest.id);
  return call ? contest.cands[call.cand] : undefined;
}

function candidateForParty(contest: Contest, party: Party | undefined): Candidate | undefined {
  return party ? contest.cands.find(candidate => candidate.party === party) : undefined;
}

function percent(contest: Contest, candidate: Candidate | undefined): string {
  if (!candidate) return '0.0%';
  const i = contest.cands.indexOf(candidate);
  return fmtPct((contest.votes[i] ?? 0) / contest.total);
}

function CandidateLine({ candidate, contest, label }: { candidate?: Candidate; contest: Contest; label?: string }) {
  if (!candidate) return <div className="ec-candidate ec-candidate-empty"><b>{label ?? 'RESULTS'}</b><span>Awaiting returns</span></div>;
  return <div className="ec-candidate" style={{ '--ec-party': partyColor(candidate.party) } as CSSProperties} data-party={candidate.party}>
    <div className="ec-portrait"><Portrait candidate={candidate} editable={false}/></div>
    <div className="ec-candidate-copy"><small>{label ?? fullParty(candidate.party)}</small><b title={candidate.name}>{candidate.name}</b><span>{label && <em>{fullParty(candidate.party)}</em>}{contest.total > 0 && <b className="ec-pct">{percent(contest, candidate)}</b>}</span></div>
  </div>;
}

function EventContent({ event, game, contest, station }: { event: NightEvent; game: Game; contest?: Contest; station: string }) {
  if (event.kind === 'milestone') return <div className="ec-milestone-body"><h2>{event.headline}</h2></div>;
  if (event.kind === 'control') {
    const winner = contest && (calledCandidate(game, contest) ?? candidateForParty(contest, event.party));
    return <>
      <div className="ec-kicker ec-alert">{station} PROJECTS</div>
      <h2 className="ec-control-title">{event.headline}</h2>
      {contest && winner && <CandidateLine candidate={winner} contest={contest} />}
    </>;
  }
  if (!contest) return <div className="ec-fallback"><h2>{event.headline}</h2></div>;

  if (event.kind === 'flip') {
    const winner = calledCandidate(game, contest) ?? candidateForParty(contest, event.party) ?? currentLeader(contest);
    return <>
      <h2 className="ec-kicker">{event.headline}</h2>
      <div className="ec-race">{raceName(contest)}</div>
      <CandidateLine candidate={winner} contest={contest} />
      <div className="ec-from">FROM {event.fromParty ? fullParty(event.fromParty) : 'THE OTHER PARTY'}</div>
    </>;
  }

  if (event.kind === 'leadChange' || event.kind === 'upset') {
    const leader = candidateForParty(contest, event.party) ?? currentLeader(contest);
    const oldLeader = candidateForParty(contest, event.fromParty) ?? contest.cands.find(candidate => candidate !== leader);
    const counted = fmtPct(contest.pctIn);
    const margin = contest.total > 0 && leader && oldLeader
      ? Math.abs(((contest.votes[contest.cands.indexOf(leader)] ?? 0) - (contest.votes[contest.cands.indexOf(oldLeader)] ?? 0)) / contest.total * 100).toFixed(1)
      : '0.0';
    return <>
      <h2 className={'ec-kicker' + (event.kind === 'upset' ? ' ec-alert' : '')}>{event.headline}</h2>
      <div className="ec-race">{raceName(contest)}</div>
      <div className="ec-versus">{event.kind === 'upset'
        ? <><CandidateLine candidate={oldLeader} contest={contest} label="TRAILING INCUMBENT"/><i>VS</i><CandidateLine candidate={leader} contest={contest} label="NOW LEADING"/></>
        : <><CandidateLine candidate={leader} contest={contest} label="NOW LEADING"/><i>VS</i><CandidateLine candidate={oldLeader} contest={contest} label="PREVIOUS LEADER"/></>}</div>
      <div className="ec-statline"><b>{margin} PT MARGIN</b><span>{counted} COUNTED</span></div>
    </>;
  }

  if (event.kind === 'splitTicket') {
    const linked = (event.contestIds ?? []).map(id => game.byId.get(id)).filter((item): item is Contest => !!item);
    const races = [contest, ...linked].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index);
    const pres = races.find(item => item.kind === 'PRES' || item.kind === 'PRES_CD');
    const other = races.find(item => item.kind === 'SEN' || item.kind === 'GOV');
    const presWinner = pres && calledCandidate(game, pres);
    const otherWinner = other && calledCandidate(game, other);
    return <>
      <h2 className="ec-kicker">{event.headline}</h2>
      <div className="ec-race">{contest.stateName}</div>
      <div className="ec-split-halves">
        <section style={{ '--ec-party': partyColor(presWinner?.party ?? 'O') } as CSSProperties}>
          <small>PRESIDENT</small><b title={presWinner?.name}>{presWinner?.name ?? 'Awaiting call'}</b><span>{presWinner ? fullParty(presWinner.party) : 'RESULTS PENDING'}</span>
        </section>
        <section style={{ '--ec-party': partyColor(otherWinner?.party ?? 'O') } as CSSProperties}>
          <small>{other ? kindLabel(other.kind).toUpperCase() : 'SENATE / GOVERNOR'}</small><b title={otherWinner?.name}>{otherWinner?.name ?? 'Awaiting call'}</b><span>{otherWinner ? fullParty(otherWinner.party) : 'RESULTS PENDING'}</span>
        </section>
      </div>
    </>;
  }

  if (event.kind === 'voteDrop') {
    const leader = currentLeader(contest);
    const ranked = contest.cands.map((candidate, i) => ({ candidate, votes: contest.votes[i] ?? 0 })).sort((a, b) => b.votes - a.votes);
    const margin = event.marginAfter ?? (contest.total > 0 ? ((ranked[0]?.votes ?? 0) - (ranked[1]?.votes ?? 0)) / contest.total * 100 : 0);
    return <>
      <h2 className="ec-kicker ec-alert">{event.headline}</h2>
      <div className="ec-race">{raceName(contest)}</div>
      <div className="ec-count-transition"><b>{fmtPct(event.pctBefore ?? 0)}</b><span>→</span><b>{fmtPct(event.pctAfter ?? contest.pctIn)}</b><small>OF EXPECTED VOTE</small></div>
      <div className="ec-vote-leader"><span title={leader?.name}>{leader ? `${leader.name} (${leader.party}) LEADS` : 'LEADER PENDING'}</span>{leader && <b>{Math.abs(margin).toFixed(1)} PT MARGIN</b>}</div>
    </>;
  }

  return <div className="ec-fallback"><h2>{event.headline}</h2></div>;
}

export function EventCard({ event, game, station, onDone, holdMs = 6500 }: EventCardProps) {
  const done = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!onDoneRef.current) return;
    done.current = false;
    const timer = window.setTimeout(() => {
      if (done.current) return;
      done.current = true;
      onDoneRef.current?.();
    }, Math.max(0, holdMs));
    return () => window.clearTimeout(timer);
  }, [event.id, holdMs]);

  const contest = game.byId.get(event.contestId ?? event.contestIds?.[0] ?? '');
  const style = { '--station': station.color, '--station-accent': station.accent ?? '#efdf17' } as CSSProperties;
  return <div className={`ec-card ec-${event.kind}`} role="status" aria-live="polite" style={style}>
    <div className="ec-frame">
      <div className="ec-layout">
        <div className="ec-topline"><span>ELECTION NIGHT</span><b title={station.name}>{station.name}</b></div>
        <div className="ec-content" style={event.party ? { '--event-party': partyColor(event.party) } as CSSProperties : undefined}>
          <EventContent event={event} game={game} contest={contest} station={station.name} />
        </div>
        <footer className="ec-copy"><span title={event.detail}>{event.detail}</span></footer>
      </div>
    </div>
  </div>;
}
