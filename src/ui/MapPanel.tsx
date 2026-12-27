import { useState } from 'react';
import type { Game } from '../sim/engine';
import { tileStyle } from './common';
import { GeoMap, type MapLayer } from './GeoMap';
import { StateMap } from './StateMap';
import { useUi } from './store';

export function MapPanel({ game, kind }: { game: Game; kind: 'PRES' | 'SEN' | 'GOV' }) {
  const { selected, select } = useUi();
  const [style, setStyle] = useState<'map' | 'tiles'>('map');
  const [layer, setLayer] = useState<MapLayer>('results');
  const [closedOnly, setClosedOnly] = useState(false);
  const cds = kind === 'PRES' ? game.contests.filter((c) => c.kind === 'PRES_CD') : [];
  return (
    <div className="mappanel">
      <div className="chips">
        <button className={'chip' + (style === 'map' ? ' on' : '')} onClick={() => setStyle('map')}>
          County map
        </button>
        <button className={'chip' + (style === 'tiles' ? ' on' : '')} onClick={() => setStyle('tiles')}>
          Tiles
        </button>
        <span className="sep" />
        <button className={'chip' + (closedOnly ? ' on' : '')} onClick={() => setClosedOnly(!closedOnly)} title="Hide states whose polls have not closed yet">
          Polls closed only
        </button>
        {style === 'map' && (
          <>
            <span className="sep" />
            {(
              [
                ['results', 'Results'],
                ['swing', 'Swing vs 2024'],
                ['prior', '2024 result'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={'chip' + (layer === k ? ' on' : '')} onClick={() => setLayer(k)}>
                {l}
              </button>
            ))}
          </>
        )}
      </div>
      <p className="muted small maphint">
        {style === 'tiles'
          ? 'One tile per state.'
          : layer === 'swing'
            ? 'Blue/red = counties shifting toward Democrats/Republicans compared with 2024. Early and mail votes can skew this: compare like with like.'
            : layer === 'prior'
              ? 'Real 2024 presidential result by county. Use it as your baseline.'
              : 'Double-click a state to zoom in. Click a county for its numbers, its 2024/2020/2016 results and its swing.'}
      </p>
      <section className="desk-map-graphic" aria-label={`${kind === 'PRES' ? 'Presidential' : kind === 'GOV' ? 'Governor' : 'Senate'} election map`}>
        <header className="desk-map-title"><h2>{kind === 'PRES' ? 'PRESIDENT' : kind === 'GOV' ? 'GOVERNOR' : 'SENATE'}</h2><span>{style === 'tiles' ? 'STATE BY STATE' : layer === 'swing' ? 'SWING VS 2024' : layer === 'prior' ? '2024 RESULTS' : 'LIVE RESULTS'}</span></header>
        {style === 'map' ? <GeoMap game={game} kind={kind} layer={layer} closedOnly={closedOnly} /> : <StateMap game={game} kind={kind} closedOnly={closedOnly} />}
      </section>
      {cds.length > 0 && (
        <div className="cdbar">
          <span className="muted small">Congressional-district electors:</span>
          {cds.map((d) => (
            <button key={d.id} className={'cdchip' + (selected === d.id ? ' sel' : '')} style={tileStyle(game, d)} onClick={() => select(d.id)} title={d.title}>
              {d.label}
            </button>
          ))}
        </div>
      )}
      <Legend game={game} />
    </div>
  );
}

function Legend({ game }: { game: Game }) {
  return (
    <div className="legend">
      <span>
        <i className="lg gray" /> not reporting
      </span>
      <span>
        <i className="lg tint" /> leading (faded = lead is small)
      </span>
      <span>
        <i className="lg solid" /> called by your desk
      </span>
      {!game.scenario.observer && <span>
        <i className="lg ring" /> a rival network has called it
      </span>}
    </div>
  );
}
