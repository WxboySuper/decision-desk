import type { Game } from '../sim/engine';
import { HouseGraphic } from './HouseGraphic';

/** The race desk's House tab uses the same national, state and district graphic as broadcast. */
export function HousePanel({ game }: { game: Game }) {
  return <HouseGraphic game={game}/>;
}
