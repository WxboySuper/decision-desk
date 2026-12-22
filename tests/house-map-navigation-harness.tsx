// Browser regression: Map → Indiana → district 01 must keep the district map visible.
// Analyze & call → Back to map must retain the state and selected district.
// After a successful House call, Return to game must restore that same selected map.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import '../src/ui/styles.css';
import { Desk } from '../src/ui/App';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/maps.css';
import '../src/ui/broadcast.css';
import '../src/ui/chamber.css';
import '../src/ui/presidential-totals.css';
import '../src/ui/call-graphic.css';
import '../src/ui/state-call-projection.css';
import '../src/ui/presidential-projection.css';

const game = new Game(generateScenario({ seed: 'HOUSE-MAP-NAVIGATION', network: 'Decision Desk', modes: { pres: false, sen: false, hou: true }, assist: 'rookie', playMode: 'live' }));
game.jumpTo(180);
createRoot(document.getElementById('root')!).render(<StrictMode><Desk game={game} onNew={() => location.reload()}/></StrictMode>);
