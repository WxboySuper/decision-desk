import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { BroadcasterPrep } from '../src/ui/BroadcasterPrep';
import { addShelfItem, moveShelfItem, removeShelfItem, renameShelfItem, shelfLabel } from '../src/ui/broadcaster-shelf';
import type { ShelfItem } from '../src/ui/broadcaster-types';

let checks = 0;
function ok(value: unknown, message: string) { checks++; if (!value) throw new Error(message); }
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

const base: ShelfItem[] = [
  { id: 'shelf-1', label: 'President', entry: { kind: 'shot', shot: { kind: 'chamber', view: 'president' } } },
  { id: 'shelf-2', label: 'Tossup', entry: { kind: 'shot', shot: { kind: 'board', board: 'closest' } } },
];
deepFreeze(base);
const duplicate = addShelfItem(base, { label: 'Again', entry: { kind: 'shot', shot: { kind: 'board', board: 'closest' } } });
ok(duplicate === base && base.length === 2, 'duplicate entry is ignored without mutation');
const added = addShelfItem(base, { label: 'Banner', entry: { kind: 'banner', spec: { tag: 'LIVE', text: 'Polls open', tone: 'first' } } });
ok(added !== base && added.length === 3 && added[2]?.id === 'shelf-3' && base.length === 2, 'add makes a new list and unique id');
ok(moveShelfItem(base, 'shelf-1', 1).map(item => item.id).join(',') === 'shelf-2,shelf-1', 'move swaps adjacent items immutably');
ok(moveShelfItem(base, 'shelf-1', -1) === base, 'move at boundary leaves shelf unchanged');
ok(removeShelfItem(base, 'shelf-1').map(item => item.id).join(',') === 'shelf-2', 'remove returns a filtered copy');
ok(renameShelfItem(base, 'shelf-1', 'Top race')[0]?.label === 'Top race' && base[0]?.label === 'President', 'rename copies item and list');
ok(shelfLabel(base[0]!.entry, () => 'Chamber shot') === 'Chamber shot', 'shot label uses caller formatter');

const game = new Game(generateScenario({
  seed: 'BCR-PREP-1', network: 'Observer', assist: 'analyst',
  modes: { pres: true, sen: true, hou: true, gov: true }, observer: { reckless: false },
}));
const shelf = addShelfItem([], { label: 'President board', entry: { kind: 'shot', shot: { kind: 'chamber', view: 'president' } } });
const html = renderToStaticMarkup(<BroadcasterPrep
  game={game} deskWatch={[game.contests[0]!.id]} shelf={shelf} onShelf={() => {}}
  autoFeed={{ items: [], index: 0, seq: 1 }} onAddToFeed={() => {}} onOpenAutoFeed={() => {}}
  onToggleWatch={() => {}} live={false} onGoLive={() => {}}
/>);
ok(html.includes('Watched races') && html.includes('Pinned graphics') && html.includes('Auto feed loop'), 'render has all three prep columns');
ok(html.includes("Tonight&#x27;s night") || html.includes("Tonight's night"), 'render includes tonight settings');
ok(html.includes(game.scenario.seed), 'render includes scenario seed');
ok(html.includes('Go on air'), 'pre-show render offers Go on air');
ok(html.includes('Suggested · toss-ups and leans') && html.includes('Toss-up'), 'render includes suggested pre-election races');
ok(html.includes('President board') && html.includes('Choose a graphic'), 'render shows pinned graphics and the add control');

ok(html.includes('The desk is watching') && html.includes(game.contests[0]!.title), 'desk flags have their own group');

console.log(`broadcaster prep tests passed (${checks} checks)`);
