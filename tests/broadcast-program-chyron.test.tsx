import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { generateScenario } from '../src/sim/generate';
import { Game } from '../src/sim/engine';
import { ProgramPicture } from '../src/ui/broadcaster-program';
import { Ctx, type UiCtx } from '../src/ui/store';

// The on-air banner sits inside the picture area, above the lower bars, so it moves with the bars.
// Checked by position in the markup: the banner must come before the end of the picture stage.

let checks = 0;
const ok = (value: unknown, message: string) => { checks++; assert.ok(value, message); };

const game = new Game(generateScenario({ seed: 'BCR-CHYRON-BARS', modes: { pres: true, sen: true, hou: true }, network: 'Test', assist: 'analyst', playMode: 'live', turnMinutes: 10 } as never));
const contest = game.contests.find(c => c.kind === 'PRES')!;
const shot = { kind: 'race', contestId: contest.id } as const;
const ui = { mp: null, game, selected: null, select: () => {}, view: 'map', setView: () => {}, openReport: () => {}, openSaves: () => {} } as unknown as UiCtx;
const markup = renderToStaticMarkup(<Ctx.Provider value={ui}>
  <ProgramPicture game={game} air={game} station={{ name: 'DDS', color: '#2f7bff' }} year={2028} primarySeason={false} primaryParties={['D', 'R']}
    nightOver={null} program={shot} programBoard={null} page={0} stage={{ phase: 'idle', kind: 'cut' }} presented={null}
    leadIn={false} overlayHeld={false} lt={{ kind: 'off' }} banners={[{ id: 'b1', tag: 'FIRST', text: 'Iowa called', tone: 'first', until: Date.now() + 60000 }]}
    crawlAuto={false} crawlLines={[]} headline={null} />
</Ctx.Provider>);

const banner = markup.indexOf('observer-chyron');
const stageEnd = markup.indexOf('</main>');
ok(banner >= 0, 'the on-air banner is drawn');
ok(stageEnd > banner, 'the on-air banner is drawn inside the picture stage, above the lower bars');

console.log(`broadcast program chyron: ${checks} checks passed`);
