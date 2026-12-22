import { useMemo } from 'react';
import { Game } from '../sim/engine';
import { generateScenario } from '../sim/generate';
import { clockParts } from './format';
import { tickerForEvent } from './observer-ticker';

/** Dev harness: open `/?observer-harness=SEED[&reckless=1]` to see a station's whole night as a timeline.
 *  It runs the same deterministic engine the broadcast uses, so a seed always shows the same calls. */
export function ObserverHarness({ seed, reckless }: { seed: string; reckless: boolean }) {
  const { game, rows } = useMemo(() => {
    const game = new Game(generateScenario({ seed, network: 'Harness', modes: { pres: true, sen: true, hou: true, gov: true }, assist: 'analyst', observer: { reckless } }));
    game.finishAll();
    const station = game.scenario.observer!.station;
    const events = game.observerEvents(0).events;
    return { game, rows: events.map(e => ({ e, text: tickerForEvent(game, e, station.name)?.text ?? e.kind })) };
  }, [seed, reckless]);
  const station = game.scenario.observer!.station;
  const kinds = rows.reduce<Record<string, number>>((acc, { e }) => ({ ...acc, [e.kind]: (acc[e.kind] ?? 0) + 1 }), {});
  return <main style={{ padding: '1rem', fontFamily: 'system-ui', maxWidth: '70rem', margin: '0 auto' }}>
    <h1><span style={{ background: station.color, display: 'inline-block', width: '.8rem', height: '1.2rem', marginRight: '.5rem' }} />{station.name} · seed {seed}{reckless ? ' · reckless' : ''}</h1>
    <p>{rows.length} events: {Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(' · ')}</p>
    <table><tbody>{rows.map(({ e, text }) => <tr key={e.id}><td style={{ paddingRight: '1rem', fontVariantNumeric: 'tabular-nums' }}>{clockParts(e.t, game.scenario.env.year).time}</td><td style={{ paddingRight: '1rem' }}>{e.kind}</td><td>{text}</td></tr>)}</tbody></table>
  </main>;
}
