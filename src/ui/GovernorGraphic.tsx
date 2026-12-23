import { useMemo, useState } from 'react';
import type { Game } from '../sim/engine';
import { GeoMap } from './GeoMap';
import { Ctx, useGameVersion, useUi } from './store';

/** Governorships up this year, not a chamber with a majority threshold. */
export function GovernorGraphic({ game, clean = false }: { game: Game; clean?: boolean }) {
  useGameVersion(game);
  const parent = useUi();
  const [selected, select] = useState<string | null>(null);
  const context = useMemo(() => ({ ...parent, selected, select }), [parent, selected]);
  const tally = game.tally('GOV');
  const called = tally.called.reduce((sum, value) => sum + value, 0);
  const selectedRace = selected ? game.byId.get(selected) : undefined;
  const races = game.contests.filter(contest => contest.kind === 'GOV');
  return <section className="governor-graphic" aria-label="Governor races at this hour">
    <header className="governor-heading"><h2>GOVERNORS AT THIS HOUR</h2><p><b>{called}</b> OF {tally.total} RACES CALLED</p></header>
    <div className="governor-totals" aria-label="Governors projected by your desk">
      <div className="governor-total governor-dem"><b>{tally.called[0]}</b><span>DEMOCRATS<small>PROJECTED WINNERS</small></span></div>
      <div className="governor-total governor-uncalled"><b>{Math.max(0, tally.total - called)}</b><span>UNCALLED<small>RACES THIS ELECTION</small></span></div>
      {tally.called[2] > 0 && <div className="governor-total governor-other"><b>{tally.called[2]}</b><span>OTHER<small>PROJECTED WINNERS</small></span></div>}
      <div className="governor-total governor-rep"><b>{tally.called[1]}</b><span>REPUBLICANS<small>PROJECTED WINNERS</small></span></div>
    </div>
    <div className="governor-map"><Ctx.Provider value={context}><GeoMap game={game} kind="GOV" broadcast fillContainer hideControls={clean}/>
      {!clean && selectedRace?.kind === 'GOV' && <button type="button" className="chamber-map-inspect" onClick={() => parent.select(selectedRace.id)}>Review {selectedRace.stateName} governor race →</button>}
    </Ctx.Provider></div>
    <footer className="governor-footer"><b>{tally.total} GOVERNOR RACES</b><p>{races.map(contest => contest.state).sort().join(' · ')}</p>{!clean && <span>Only this election’s races are shown. Double-click a state for counties.</span>}</footer>
  </section>;
}
