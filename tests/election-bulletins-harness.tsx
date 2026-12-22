// Silent, development-only artwork preview. ?case=close shows the close-race card.
// &play=1 plays through the grouped update; otherwise the completed artwork stays up.
import { useEffect, useState } from 'react';
import '../src/ui/styles.css';
import { Desk } from '../src/ui/App';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { createRoot } from 'react-dom/client';
import { ElectionBulletinGraphic } from '../src/ui/ElectionBulletinGraphic';
import type { ElectionBulletin } from '../src/ui/election-bulletins';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/broadcast.css';
import '../src/ui/state-call-projection.css';
import '../src/ui/election-bulletins.css';
import '../src/ui/maps.css';
import '../src/ui/chamber.css';
import '../src/ui/presidential-totals.css';

const params = new URLSearchParams(location.search);
// Preview either site theme without changing the saved player preference.
const theme = params.get('theme');
if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
const close = params.get('case') === 'close';
const grouped = params.get('case') === 'grouped';
for (const [party, name, file] of [['R', 'Donald Trump', 'trump.jpg'], ['D', 'Joe Biden', 'biden.png']]) {
  const key = `decision-desk:portrait:${party}:${name}`;
  if (!localStorage.getItem(key)) localStorage.setItem(key, `/tests/assets/state-projection/${file}`);
}
const bulletin: ElectionBulletin = {
  id: 'preview', fromT: grouped ? 115 : 55, toT: grouped ? 120 : 60,
  closings: close ? [] : !grouped ? [{ state: 'SC', stateName: 'South Carolina', closeT: 60, offices: ['President', 'Senate', 'House'], races: 9 }] : [
    { state: 'PA', stateName: 'Pennsylvania', closeT: 120, offices: ['President', 'Senate', 'House'], races: 19 },
    { state: 'MI', stateName: 'Michigan', closeT: 120, offices: ['President', 'Senate', 'House'], races: 15 },
    { state: 'IL', stateName: 'Illinois', closeT: 120, offices: ['President', 'House'], races: 18 },
    { state: 'MO', stateName: 'Missouri', closeT: 120, offices: ['President', 'Governor', 'House'], races: 10 },
    { state: 'NJ', stateName: 'New Jersey', closeT: 120, offices: ['President', 'House'], races: 13 },
    { state: 'DE', stateName: 'Delaware', closeT: 120, offices: ['President', 'Governor', 'House'], races: 3 },
  ],
  tooClose: close ? [{
    id: 'PRES-GA', state: 'GA', stateName: 'Georgia', title: 'Georgia — President', kind: 'PRES', electoralVotes: 16, pctIn: .99, total: 4995782,
    candidates: [
      { candidate: { name: 'Donald Trump', last: 'Trump', party: 'R' }, votes: 2457925, share: .492 },
      { candidate: { name: 'Joe Biden', last: 'Biden', party: 'D' }, votes: 2471982, share: .495 },
    ],
  }] : [],
};
function Preview() {
  const [replay, setReplay] = useState(0);
  return <ElectionBulletinGraphic key={replay} bulletin={bulletin} year={2020} network="Decision Desk" autoAdvance={params.has('play')} continueLabel="Replay preview →" onContinue={() => setReplay(value => value + 1)}/>;
}
function NoticePreview() {
  const [game] = useState(() => {
    const game = new Game(generateScenario({ seed: 'POLL-NOTICE-PREVIEW', network: 'Decision Desk', modes: { pres: true, sen: true, hou: true }, assist: 'rookie', playMode: 'live', aiRivalCount: 0 }));
    game.jumpTo(59); game.setSpeed(0);
    return game;
  });
  useEffect(() => {
    const timer = window.setTimeout(() => { game.setPlaying(true); game.jumpTo(60); }, 1500);
    return () => { window.clearTimeout(timer); game.setPlaying(false); };
  }, [game]);
  return <Desk game={game} onNew={() => location.reload()}/>;
}
createRoot(document.getElementById('root')!).render(params.get('case') === 'notice' ? <NoticePreview/> : <Preview/>);
