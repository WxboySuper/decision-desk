import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { IconButton } from '../src/ui/common';
import { RaceBoard } from '../src/ui/RaceBoard';
import { Report } from '../src/ui/Report';
import { SavesDialog } from '../src/ui/SavesDialog';
import { Lobby, MpEntry } from '../src/ui/mp/Lobby';
import { LocalMusicPanel } from '../src/ui/LocalMusicPanel';
import { localMusic } from '../src/ui/local-music';
import { LiveSidebar } from '../src/ui/LiveSidebar';
import { PracticeCoach } from '../src/ui/LegacyTutorial';
import { Ctx } from '../src/ui/store';
import { DEFAULT_ROOM_OPTIONS } from '../src/shared/protocol';
import type { MpClient } from '../src/ui/mp/client';

let checks = 0;
function ok(value: unknown, message: string) {
  checks++;
  assert.ok(value, message);
}

const noop = () => {};

// Minimal localStorage stub for MpEntry under Node.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
    configurable: true,
  });
}

// 1. IconButton primitive behavior and compile-time label requirement.
{
  const basic = renderToStaticMarkup(<IconButton label="Close panel" icon="✕" />);
  ok(basic.includes('type="button"'), 'IconButton defaults type to button');
  ok(basic.includes('aria-label="Close panel"'), 'IconButton sets aria-label');
  ok(basic.includes('<span aria-hidden="true">✕</span>'), 'IconButton hides icon glyph from screen readers');
  ok(!basic.includes('aria-pressed'), 'IconButton omits aria-pressed when undefined');
  ok(!basic.includes('aria-expanded'), 'IconButton omits aria-expanded when undefined');
  ok(!basic.includes('title='), 'IconButton omits title unless explicitly passed');

  const toggle = renderToStaticMarkup(<IconButton label="Pin panel" icon="★" pressed={true} expanded={false} title="Pin" />);
  ok(toggle.includes('aria-pressed="true"'), 'IconButton sets aria-pressed when provided');
  ok(toggle.includes('aria-expanded="false"'), 'IconButton sets aria-expanded when provided');
  ok(toggle.includes('title="Pin"'), 'IconButton passes through explicit title');

  // Compile-time guard: omitting `label` must be rejected by TypeScript.
  const _typeCheck = () => (
    // @ts-expect-error IconButton requires the label prop
    <IconButton icon="✕" />
  );
  void _typeCheck;
}

const game = new Game(
  generateScenario({
    seed: 'A11Y01',
    playMode: 'turn',
    turnMinutes: 5,
    modes: { pres: true, sen: false, hou: false },
    network: 'Test Desk',
    assist: 'rookie',
  }),
);
const firstContest = game.contests[0];
game.toggleStar(firstContest.id);
const uiCtx = {
  game,
  selected: firstContest.id,
  select: noop,
  view: 'overview' as const,
  setView: noop,
  openReport: noop,
  openSaves: noop,
  openHelp: noop,
  mp: null,
};

// 2. RaceBoard star toggle button.
{
  const html = renderToStaticMarkup(
    <Ctx.Provider value={uiCtx}>
      <RaceBoard game={game} />
    </Ctx.Provider>,
  );
  ok(
    html.includes(`aria-label="Watch ${firstContest.title}"`) && html.includes('aria-pressed="true"'),
    'RaceBoard renders race-specific aria-label and aria-pressed="true" on starred race',
  );
  ok(html.includes('aria-pressed="false"'), 'RaceBoard renders aria-pressed="false" on unstarred races');
  ok(html.includes('<span aria-hidden="true">★</span>'), 'RaceBoard hides star glyph with aria-hidden');
}

// 3. Report close button.
{
  const html = renderToStaticMarkup(<Report game={game} onClose={noop} onNew={noop} />);
  ok(html.includes('aria-label="Close"'), 'Report close button has accessible label');
  ok(html.includes('<span aria-hidden="true">✕</span>'), 'Report close glyph is aria-hidden');
}

// 4. SavesDialog close button and explicit sr-only save-name label.
{
  const html = renderToStaticMarkup(<SavesDialog game={game} onLoad={noop} onClose={noop} />);
  ok(html.includes('aria-label="Close"'), 'SavesDialog close button has accessible label');
  ok(html.includes('<span aria-hidden="true">✕</span>'), 'SavesDialog close glyph is aria-hidden');
  const labelMatch = html.match(/<label for="([^"]+)" class="sr-only">Save name<\/label>/);
  ok(labelMatch, 'SavesDialog renders sr-only label for save name');
  ok(html.includes(`<input id="${labelMatch![1]}"`), 'SavesDialog save-name input id matches label htmlFor');
}

// 5. MpEntry room-code visible label and Lobby seed-randomizer IconButtons.
{
  const entryHtml = renderToStaticMarkup(<MpEntry onClient={noop} onBack={noop} />);
  const labelMatch = entryHtml.match(/<label for="([^"]+)"[^>]*>Room code<\/label>/);
  ok(labelMatch, 'MpEntry renders visible label for Room code');
  ok(entryHtml.includes(`<input id="${labelMatch![1]}"`), 'MpEntry room-code input id matches label htmlFor');

  const makeMockClient = (watch: boolean): MpClient =>
    ({
      code: 'ABCD12',
      subscribe: () => noop,
      getVersion: () => 1,
      setOptions: noop,
      start: noop,
      state: {
        connected: true,
        you: 'p1',
        spectating: false,
        spectators: 0,
        players: [{ id: 'p1', name: 'Host', host: true, connected: true }],
        options: {
          ...DEFAULT_ROOM_OPTIONS('SEED01'),
          watch: watch ? { observer: { reckless: false } } : undefined,
        },
        error: '',
      },
    }) as unknown as MpClient;

  const lobbyHtml = renderToStaticMarkup(<Lobby client={makeMockClient(false)} onLeave={noop} />);
  ok(lobbyHtml.includes('aria-label="Generate random seed"'), 'Standard Lobby seed button has accessible label');
  ok(lobbyHtml.includes('<span aria-hidden="true">🎲</span>'), 'Standard Lobby seed glyph is aria-hidden');

  const watchLobbyHtml = renderToStaticMarkup(<Lobby client={makeMockClient(true)} onLeave={noop} />);
  ok(watchLobbyHtml.includes('aria-label="Generate random seed"'), 'Watch-party Lobby seed button has accessible label');
  ok(watchLobbyHtml.includes('<span aria-hidden="true">🎲</span>'), 'Watch-party Lobby seed glyph is aria-hidden');
}

// 6. LocalMusicPanel transport and playlist buttons.
{
  localMusic.open();
  const html = renderToStaticMarkup(<LocalMusicPanel />);
  ok(html.includes('aria-label="Previous track"'), 'LocalMusicPanel previous button has accessible label');
  ok(html.includes('aria-label="Next track"'), 'LocalMusicPanel next button has accessible label');
  ok(html.includes('<span aria-hidden="true">|◀</span>'), 'LocalMusicPanel previous glyph is aria-hidden');
  ok(html.includes('<span aria-hidden="true">▶|</span>'), 'LocalMusicPanel next glyph is aria-hidden');
  localMusic.close();
}

// 7. LiveSidebar dock and hide buttons.
{
  const html = renderToStaticMarkup(
    <Ctx.Provider value={uiCtx}>
      <LiveSidebar game={game} side="left" onSide={noop} />
    </Ctx.Provider>,
  );
  ok(html.includes('aria-label="Dock race list left"') && html.includes('aria-pressed="true"'), 'LiveSidebar left dock button has aria-label and aria-pressed');
  ok(html.includes('aria-label="Dock race list right"') && html.includes('aria-pressed="false"'), 'LiveSidebar right dock button has aria-label and aria-pressed');
  ok(html.includes('aria-label="Hide race list"'), 'LiveSidebar hide button has aria-label');
  ok(html.includes('<span aria-hidden="true">◧</span>') && html.includes('<span aria-hidden="true">◨</span>'), 'LiveSidebar dock glyphs are aria-hidden');
}

// 8. LegacyTutorial PracticeCoach minimize and close buttons.
{
  const html = renderToStaticMarkup(
    <Ctx.Provider value={uiCtx}>
      <PracticeCoach game={game} onExit={noop} />
    </Ctx.Provider>,
  );
  ok(html.includes('aria-label="Minimize practice coach"') && html.includes('aria-expanded="true"'), 'PracticeCoach minimize button has aria-label and aria-expanded');
  ok(html.includes('aria-label="Close practice coach"'), 'PracticeCoach close button has aria-label');
  ok(html.includes('<span aria-hidden="true">▾</span>') && html.includes('<span aria-hidden="true">✕</span>'), 'PracticeCoach glyphs are aria-hidden');
}

console.log(`a11y controls tests passed (${checks} checks)`);
