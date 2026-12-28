import { useEffect, useId, useState, type ReactNode } from 'react';
import { RIVAL_MIN_PCT_IN, RIVAL_MIN_VOTE_AGE, SPEEDS, type Game } from '../sim/engine';
import type { SetupOptions } from '../sim/types';
import { AccessibleDialog } from './AccessibleDialog';
import { SPEED_LABELS } from './format';
import { IconButton } from './common';
import { useUi } from './store';

/** A fixed seed so the practice night is the same for everyone: Indiana and Kentucky close first, votes arrive on turn 4. */
export const PRACTICE_SETUP: SetupOptions = {
  seed: 'LEARN',
  modes: { pres: true, sen: false, hou: false },
  network: 'Practice Desk',
  assist: 'rookie',
  playMode: 'turn',
  turnMinutes: 5,
};

/** Race values, mirrored from the generator (a test checks these against real contests). */
export const raceWeight = {
  PRES: (ev: number) => 40 + 3 * ev,
  PRES_CD: () => 40,
  SEN: () => 150,
  GOV: () => 150,
  HOU: () => 25,
};
export const miscallPenalty = (w: number) => 150 + 3 * w;
export const retractPenalty = (w: number) => 30 + w / 2;

const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

interface Page {
  id: string;
  title: string;
  body: ReactNode;
}

export function pages(): Page[] {
  const w = raceWeight.PRES(10);
  const minPct = Math.round(RIVAL_MIN_PCT_IN * 100);
  return [
    {
      id: 'goal',
      title: 'The goal',
      body: (
        <>
          <p>
            You are the <b>decision desk</b> of a TV network. Votes come in county by county, and your job is to <b>call</b> each race for the right winner, <b>before the other networks</b> and without ever being wrong.
          </p>
          <ul>
            <li>
              <b>President:</b> 538 electoral votes, 270 to win. Maine and Nebraska split their electors: the statewide race is worth 2, and ME-1, ME-2, NE-1, NE-2 and NE-3 are separate one-vote races.
            </li>
            <li>
              <b>Senate:</b> 100 seats, including the seats that are not up this year. A party needs 51, or 50 if it holds the vice presidency. The marker on the Senate bar sits at the 50-seat tie-break line.
            </li>
            <li>
              <b>House:</b> 435 districts, 218 for a majority.
            </li>
            <li>
              <b>Governors:</b> statewide elections with their own candidates and county returns. Each call projects one governor; these results do not award electoral votes or decide control of Congress.
            </li>
          </ul>
          <p>
            States and counties are real. Candidates are fictional, and every night is new: new national mood, new polls, new count. The scenario seed is shown at the top so a night can be replayed.
          </p>
          <p className="callout">
            Wrong calls hurt far more than right calls help, so <b>patience is a strategy</b>. Nobody is forcing you to call early.
          </p>
        </>
      ),
    },
    {
      id: 'night',
      title: 'How a night unfolds',
      body: (
        <>
          <p>
            The clock starts at <b>6:00 PM Eastern</b>. Polls close state by state (in a full night, Indiana and Kentucky close first, at 6:00 PM), and you cannot call a race before its polls close.
          </p>
          <p>Votes then arrive in batches, and the order of those batches is the whole puzzle:</p>
          <ul>
            <li>
              <b>Small and rural counties usually report first.</b> Big cities come later, so the early count can look better for one party than the final result.
            </li>
            <li>
              <b>Early and mail ballots</b> are counted at a different time from <b>Election Day</b> votes, and they usually lean differently. Depending on the state, that produces a <i>red mirage</i> or a <i>blue shift</i>, and the direction changes from night to night.
            </li>
            <li>
              <b>States count at different speeds.</b> Florida can be mostly done within a couple of hours. Pennsylvania, Arizona, Nevada and California can take much longer, and some counties finish days later.
            </li>
          </ul>
          <p>
            <b>Est. vote in</b> is the share of the <i>expected</i> vote that has been counted. The expectation is an estimate, so it can be off. A race can sit near 99% for a long time while late ballots trickle in.
          </p>
          <p>
            <b>Too early to call</b> means more evidence is needed. Choose <b>Project too close to call</b> in a race’s call panel to announce that your desk is withholding a winner. The model can recommend it, and rival desks can make their own designation. It stays on the race until a winner is called or counting finishes; it awards no points or electoral votes. Multiplayer reveals these decisions together after the turn. Poll-closing bulletins announce polls that have just closed; between-turn reports recap the completed turn.
          </p>
        </>
      ),
    },
    {
      id: 'modes',
      title: 'Live clock or turns',
      body: (
        <>
          <h4>Live clock</h4>
          <p>
            Votes stream in on their own. Use <b>Play / Pause</b> and the speed buttons: {SPEED_LABELS.join(', ')} (election-minutes per real second: {SPEEDS.join(', ')}). It starts at 0.25×, and the slowest speeds let you follow individual county drops.
          </p>
          <ul>
            <li>
              <Kbd>Space</Kbd> play or pause · <Kbd>→</Kbd> step to the next batch · <Kbd>1</Kbd>–<Kbd>9</Kbd> pick a speed · <Kbd>N</Kbd> jump to the next poll closing.
            </li>
            <li>
              <b>+1h</b> and <b>Next close</b> fast-forward. <b>Auto-pause</b> (off by default) can stop the clock when a race becomes callable, when a network calls, or when polls close.
            </li>
          </ul>
          <h4>Turn-based</h4>
          <p>
            Nothing moves until <b>you</b> press <b>End turn</b> (<Kbd>Space</Kbd> or <Kbd>Enter</Kbd>). Each turn is <b>exactly</b> the number of minutes you chose (1, 2, 5 or 10), even if nothing was reported in it, so a 5-minute game reads 6:05, 6:10, 6:15…
          </p>
          <ol>
            <li>You look at the board and make any calls.</li>
            <li>
              You press <b>End turn</b>. The other networks now decide, using the data you already had in front of you.
            </li>
            <li>The clock advances and the new votes arrive.</li>
            <li>
              A <b>turn report</b> shows what happened. Press <Kbd>Enter</Kbd> or <b>Continue</b> to start the next turn.
            </li>
          </ol>
          <p>
            Quiet stretch? <b>Skip to next votes</b> advances to the next batch in one step. It always lands on a turn boundary, so the clock stays on the grid. <b>Finish night</b> processes everything that remains.
          </p>
        </>
      ),
    },
    {
      id: 'board',
      title: 'Finding your way around',
      body: (
        <>
          <ul>
            <li>
              <b>Big Board:</b> the three seat bars (a solid color means called by <i>your</i> desk, faded means currently ahead in the votes counted but not called), plus lists of races that look callable, races a network has called that you haven't, big races still counting, and the next poll closing. It also holds the pre-election briefing.
            </li>
            <li>
              <b>President / Senate:</b> a <b>county map</b> or tiles. <b>Counties</b> shows every county; <b>States</b> hides the counties and colors each state by its overall result. <b>Polls closed only</b> hides states that have not closed yet. Click a state to open it, and click <b>← Whole US</b> to zoom back out. Hover any county for its votes, % in, swing and its 2024, 2020 and 2016 results.
            </li>
            <li>
              <b>Map layers:</b> <b>Results</b> (who is ahead), <b>Swing vs 2024</b> (blue or red = counties moving toward Democrats or Republicans compared with 2024) and <b>2024 result</b> (a baseline you can look at even before anything reports).
            </li>
            <li>
              <b>House:</b> one tile per district, with filters (Polls closed, Uncalled, Competitive, Counting, Looks callable).
            </li>
            <li>
              <b>Race Board:</b> every race in a sortable, filterable table. The ★ marks races you want to keep an eye on.
            </li>
            <li>
              <b>Calls &amp; Score:</b> standings against the other networks and your full call log.
            </li>
          </ul>
          <p>
            The <b>Wire</b> at the bottom right logs poll closings, first votes, races that become callable, lead changes and network calls. Click an item to jump to the race. The <b>💾 Saves</b> button and <Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> are covered on the last page.
          </p>
        </>
      ),
    },
    {
      id: 'race',
      title: 'Reading a race',
      body: (
        <>
          <p>Click any race to open its panel. From top to bottom:</p>
          <ul>
            <li>
              <b>Candidates</b> with votes and share, then <b>Est. vote in</b>, <b>Votes counted</b>, counties (or precincts) reporting and the current <b>Lead</b>.
            </li>
            <li>
              <b>Last election here</b> and <b>Swing so far.</b> Swing compares what has been counted with how the <i>same counties</i> voted last time, weighted by votes. If a candidate is running ahead of their last-election numbers in most places, the remaining vote may follow. It can be skewed by early and mail votes, so compare like with like.
            </li>
            <li>
              <b>Decision desk model:</b> projects the final margin, estimates the outstanding vote and shows what the trailing candidate would need from it. See the assistance levels below.
            </li>
            <li>
              <b>Margin over time</b>, then <b>Pre-election polling</b> and the <b>exit poll</b>.
            </li>
            <li>
              <b>Results by county:</b> each county's leader, its 2024 margin, its swing, its votes, how much is in and the estimated outstanding vote. Look for large counties that have not reported yet, and which way they leaned last time.
            </li>
          </ul>
          <p className="callout">
            Polls can be biased, and exit polls are noisy, especially in the first hours. They set expectations, and <b>they are not a reason to call a close race on their own.</b>
          </p>
        </>
      ),
    },
    {
      id: 'calling',
      title: 'Calling a race and scoring',
      body: (
        <>
          <p>
            Open a race after its polls have closed, click a candidate, then click again on <b>Confirm</b> (you have about four seconds). A call is not final until the race is fully counted: until then it shows as <i>pending</i>, and you may <b>retract</b> it for a small penalty.
          </p>
          <table className="tbl dense scoretbl">
            <thead>
              <tr>
                <th>Race</th>
                <th className="r">Base value</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>President, a state</td>
                <td className="r">40 + 3 × electoral votes</td>
              </tr>
              <tr>
                <td>President, Maine/Nebraska district</td>
                <td className="r">40</td>
              </tr>
              <tr>
                <td>Senate</td>
                <td className="r">150</td>
              </tr>
              <tr>
                <td>House</td>
                <td className="r">25</td>
              </tr>
            </tbody>
          </table>
          <ul>
            <li>
              <b>Right call:</b> base value × a timing multiplier. If no other network ever calls the race, it is ×1.5.
            </li>
            <li>
              <b>Wrong call (miscall):</b> −(150 + 3 × base value). A 10-electoral-vote state has a base value of {w}, so a right call is worth about {w} and a miscall costs {miscallPenalty(w)}.
            </li>
            <li>
              <b>Retraction:</b> −(30 + half the base value) ({retractPenalty(w)} for that same state).
            </li>
          </ul>
          <h4>The timing multiplier</h4>
          <p>
            It compares your call time with the <b>earliest</b> other network. It runs from ×0.5 (you were very late) up to ×2 (you were well ahead) and is ×1 when you call at the same moment.
          </p>
          <ul>
            <li>
              <b>Live clock:</b> each 60 election-minutes ahead of the first network adds ×0.5, so calling an hour early is ×1.5 and two hours early is the ×2 maximum.
            </li>
            <li>
              <b>Turn-based:</b> networks are stamped half a turn <i>after</i> the point you act. Calling in the same turn is ×1.25, one turn earlier is ×1.75, and two turns earlier is the ×2 maximum. Calling one turn after them is ×0.75.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'networks',
      title: 'The other networks',
      body: (
        <>
          <p>
            Rival networks never call from polls alone. Each one waits until a race has <b>at least {minPct}% of the expected vote in</b>, that vote has been on the board for <b>at least {RIVAL_MIN_VOTE_AGE} election-minutes</b>, and the desk's own estimate clears that network's personal confidence bar (somewhere between 98.5% and 99.95%, different for each network).
          </p>
          <p>
            That is your window. If you are patient, you can still beat the networks on every race where the count makes the answer obvious, and you never have to call blind.
          </p>
          <ul>
            <li>
              In <b>turn-based</b> play, networks decide at the <i>end</i> of your turn using the board you were already looking at, so you always get the first look.
            </li>
            <li>
              In <b>multiplayer</b>, human players are networks too: everyone's calls for a turn are revealed together after all of you lock in. There are always two AI networks as well.
            </li>
          </ul>
          <p className="callout">
            A network can be wrong too. If it calls early and the count turns around, it loses points the same way you would.
          </p>
        </>
      ),
    },
    {
      id: 'assist',
      title: 'The decision desk model',
      body: (
        <>
          <p>
            The model combines the pre-election polls, the exit poll (once polls close) and the vote counted so far. It knows roughly how early, mail and Election Day votes tend to lean, and where each county voted last time, then estimates where the remaining votes will land and how sure it is.
          </p>
          <ul>
            <li>
              <b>Rookie:</b> shows a confidence percentage. A green <b>READY</b> badge appears once real votes are in and confidence is at least 99.5%. The Big Board's "Ready to call" list starts at 97%.
            </li>
            <li>
              <b>Analyst:</b> shows the projection, the outstanding vote and what the trailing candidate needs, but <b>no confidence number</b>.
            </li>
            <li>
              <b>Veteran:</b> no model. You have the counts, the county table, last-election numbers, polls and the exit poll, and your own judgment.
            </li>
          </ul>
          <p>
            <b>Before any votes are counted,</b> the model's reading is only a polls-based estimate, and the panel says so. Wait for real results.
          </p>
          <p className="callout">
            READY is not a guarantee. In testing, calls made at 99.5%+ confidence were wrong roughly 1 time in 500. That is rare, but a miscall costs a lot more than a right call earns, so a quick look at the county table is still worth it.
          </p>
        </>
      ),
    },
    {
      id: 'saving',
      title: 'Saving, sharing and multiplayer',
      body: (
        <>
          <h4>Save points</h4>
          <p>
            Click <b>💾 Saves</b> to save the exact moment (votes counted, your calls, network calls, polls and charts) and come back later. <Kbd>Ctrl</Kbd>+<Kbd>S</Kbd> quick-saves. The game autosaves every 10 turns (turn-based) or about every 45 seconds (live clock). Saves live in this browser, and you can export one as a file and import it elsewhere. Load them from the start screen with <b>Load a saved game</b>. Saves are single-player only.
          </p>
          <h4>Playing with friends</h4>
          <ol>
            <li>
              Click <b>Play with friends</b>, enter a network name and <b>Create room</b>. Share the invite link or the 5-character code (up to 4 players).
            </li>
            <li>The host picks the races, assistance level, turn length and an optional turn timer, then starts the night. Everyone gets the identical night.</li>
            <li>
              Clicking a candidate only <b>stages</b> your call, and nobody else can see it. Press <b>Lock in turn</b> when you are ready. Once everyone has locked in, all calls are revealed together.
            </li>
            <li>Calls are final in multiplayer. If you lose your connection, reload and you will rejoin the room and be replayed back to where you were. Rooms stay on the server for 24 hours of inactivity.</li>
          </ol>
        </>
      ),
    },
  ];
}

export function HowToPlay({ onClose, onPractice }: { onClose: () => void; onPractice?: () => void }) {
  const all = pages();
  const [i, setI] = useState(0);
  const titleId = useId();
  const p = all[i];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((n) => Math.min(all.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [all.length]);
  return (
    <AccessibleDialog className="modal howto kit-theme" ariaLabelledBy={titleId} onClose={onClose} onClick={onClose}>
      <div className="modalcard howtocard" onClick={(e) => e.stopPropagation()}>
        <div className="mhead">
          <div>
            <span className="kindtag">How to play</span>
            <h2 id={titleId}>{p.title}</h2>
          </div>
          <button type="button" className="btn ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="howtobody">
          <nav className="howtonav">
            {all.map((x, n) => (
              <button key={x.id} className={'howtotab' + (n === i ? ' on' : '')} onClick={() => setI(n)}>
                <span>{n + 1}</span> {x.title}
              </button>
            ))}
          </nav>
          <div className="howtopage">{p.body}</div>
        </div>
        <div className="mfoot">
          <span className="muted small" style={{ marginRight: 'auto' }}>
            Page {i + 1} of {all.length} · use ← → to move, Esc to close
          </span>
          <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>
            ← Back
          </button>
          {i < all.length - 1 ? (
            <button className="btn primary" onClick={() => setI(i + 1)}>
              Next →
            </button>
          ) : onPractice ? (
            <button className="btn primary" onClick={onPractice}>
              🎓 Start the guided practice night
            </button>
          ) : (
            <button className="btn primary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </AccessibleDialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Guided practice night: a checklist coach that follows what you actually do.
// ---------------------------------------------------------------------------------------------

interface Step {
  id: string;
  title: string;
  body: ReactNode;
  /** true once the player has done it; manual steps use the "Got it" button instead */
  done?: (game: Game, selected: string | null, view: string) => boolean;
}

const STEPS: Step[] = [
  {
    id: 'intro',
    title: 'Welcome to the desk',
    body: (
      <>
        This practice night covers the presidential race only, in <b>turn-based</b> mode on <b>Rookie</b> assistance. Look at the <b>Big Board</b> in the middle: the bar fills in as you <i>call</i> states (solid) and as states start to lead (faded). Nothing is counted yet.
      </>
    ),
  },
  {
    id: 'open',
    title: 'Open a race',
    body: (
      <>
        Click the <b>President</b> tab, then click <b>Indiana</b> or <b>Kentucky</b>. They close first, at 6:00 PM. The race panel on the right shows its candidates, polls and exit poll. You can already see the pre-election polling there, but nothing has been counted.
      </>
    ),
    done: (_g, selected) => selected !== null,
  },
  {
    id: 'turn',
    title: 'End your first turn',
    body: (
      <>
        Press <b>End turn ▶</b> in the top bar (or <Kbd>Space</Kbd>). Each turn is exactly 5 minutes of election night. A <b>turn report</b> will appear. Press <Kbd>Enter</Kbd> to continue.
      </>
    ),
    done: (g) => g.turn > 1,
  },
  {
    id: 'votes',
    title: 'Wait for the first votes',
    body: (
      <>
        Keep ending turns until a race shows votes. If nothing is happening you can use <b>Skip to next votes ⏭</b>. The other networks will not call anything until a race has about {Math.round(RIVAL_MIN_PCT_IN * 100)}% of the vote in and that vote has been on the board for {RIVAL_MIN_VOTE_AGE} minutes.
      </>
    ),
    done: (g) => g.contests.some((c) => c.total > 0),
  },
  {
    id: 'panel',
    title: 'Read a race with votes',
    body: (
      <>
        Click a race that has votes. Check <b>Est. vote in</b> and the <b>Lead</b>. Then look at <b>Last election here</b> and <b>Swing so far</b> (are the same counties voting differently than last time?) and the <b>Results by county</b> table: which counties are still out, and how did they vote in 2024?
      </>
    ),
    done: (g, selected) => {
      const c = selected ? g.byId.get(selected) : undefined;
      return !!c && c.total > 0;
    },
  },
  {
    id: 'map',
    title: 'Try the county map',
    body: (
      <>
        Open the <b>President</b> tab and look at the map. Try the <b>States</b> toggle to hide the counties, <b>Swing vs 2024</b> to see where counties are moving, and click a state to zoom in. Hover a county for its numbers.
      </>
    ),
    done: (_g, _s, view) => view === 'president',
  },
  {
    id: 'ready',
    title: 'Wait for a race to become READY',
    body: (
      <>
        On Rookie, a green <b>READY</b> badge appears on a race when real votes are in and the model is at least 99.5% sure. Open it and read the <b>Decision desk model</b>. It tells you who it projects, how many votes are still out and what the trailing candidate would need.
      </>
    ),
    done: (g) => g.contests.some((c) => c.total > 0 && !!c.model && c.model.p >= 0.995 && g.t >= c.closeT),
  },
  {
    id: 'call',
    title: 'Make your first call',
    body: (
      <>
        Open a READY race, click the candidate you think won, and click again on <b>Confirm</b>. A right call earns the race's base value, and more if you beat the networks. A wrong one costs far more. Then press <b>End turn</b>: networks decide after you, so a call you make now beats any network call in the same turn.
      </>
    ),
    done: (g) => g.calls.size > 0 || g.score().retracted > 0,
  },
  {
    id: 'finish',
    title: 'That is the core loop',
    body: (
      <>
        Keep going: wait for votes, read the count, make calls. Your verdict on each call appears when its race is fully counted. Press <b>💾 Saves</b> any time to save your place, or <b>? Help</b> to reopen the guide. You can dismiss this coach whenever you like.
      </>
    ),
  },
];

export const PRACTICE_STEPS = STEPS;

export function PracticeCoach({ game, onExit }: { game: Game; onExit: () => void }) {
  const { selected, view } = useUi();
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [achieved, setAchieved] = useState<Set<string>>(new Set());
  const [min, setMin] = useState(false);

  // record each objective as soon as it has been met (so it stays checked)
  const newly = STEPS.filter((s) => s.done && !achieved.has(s.id) && s.done(game, selected, view)).map((s) => s.id);
  useEffect(() => {
    if (newly.length) setAchieved((a) => new Set([...a, ...newly]));
  }, [newly.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const isDone = (s: Step) => (s.done ? achieved.has(s.id) || newly.includes(s.id) : acked.has(s.id));
  const current = STEPS.find((s) => !isDone(s));
  const doneCount = STEPS.filter(isDone).length;

  return (
    <aside className={'coach' + (min ? ' min' : '')} aria-label="Guided practice">
      <div className="coachhead">
        <b>🎓 Practice night</b>
        <span className="muted small">
          {doneCount}/{STEPS.length}
        </span>
        <IconButton
          className="btn ghost"
          label={min ? 'Expand practice coach' : 'Minimize practice coach'}
          title={min ? 'Expand' : 'Minimize'}
          icon={min ? '▴' : '▾'}
          expanded={!min}
          onClick={() => setMin(!min)}
        />
        <IconButton
          className="btn ghost"
          label="Close practice coach"
          title="Close the coach"
          icon="✕"
          onClick={onExit}
        />
      </div>
      {!min && (
        <>
          <ol className="coachlist">
            {STEPS.map((s) => (
              <li key={s.id} className={isDone(s) ? 'done' : s === current ? 'now' : ''}>
                <span>{isDone(s) ? '✓' : '○'}</span> {s.title}
              </li>
            ))}
          </ol>
          {current ? (
            <div className="coachbody">
              <h4>{current.title}</h4>
              <p>{current.body}</p>
              {!current.done && (
                <button className="btn primary" onClick={() => setAcked((a) => new Set([...a, current.id]))}>
                  Got it →
                </button>
              )}
            </div>
          ) : (
            <div className="coachbody">
              <h4>You've done the basics</h4>
              <p>The night keeps going. Use the full guide (? Help) any time. Good luck.</p>
              <button className="btn primary" onClick={onExit}>
                Close the coach
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}
