import { useState } from 'react';
import type { Game } from '../sim/engine';
import { HouseGrid } from './HouseGrid';
import { HouseSeatsMap } from './HouseSeatsMap';
import './chamber.css';

let sessionStyle: 'map' | 'tiles' = 'map';

/** The race desk's House tab: map first, tiles one click away. */
export function HousePanel({ game }: { game: Game }) {
  const [style, setStyleState] = useState(sessionStyle);
  const setStyle = (next: 'map' | 'tiles') => { sessionStyle = next; setStyleState(next); };
  return <div className="house-panel">
    <div className="chips" role="group" aria-label="House view">
      <button type="button" className={'chip' + (style === 'map' ? ' on' : '')} aria-pressed={style === 'map'} onClick={() => setStyle('map')}>Map</button>
      <button type="button" className={'chip' + (style === 'tiles' ? ' on' : '')} aria-pressed={style === 'tiles'} onClick={() => setStyle('tiles')}>Tiles</button>
    </div>
    {style === 'map' ? <div className="house-panel-map"><HouseSeatsMap game={game} /></div> : <HouseGrid game={game} />}
  </div>;
}
