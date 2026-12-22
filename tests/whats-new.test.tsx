import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { WhatsNewDialog } from '../src/ui/WhatsNew';
import { WHATS_NEW } from '../src/ui/whats-new';

const html = renderToStaticMarkup(<WhatsNewDialog onClose={() => {}} />);
assert.match(html, /role="dialog"/);
assert.match(html, /aria-labelledby=/);
for (const group of WHATS_NEW) assert.ok(group.items.length > 0, `${group.title} has entries`);
assert.doesNotMatch(JSON.stringify(WHATS_NEW), /#\d+/, 'player list has no PR numbers');
console.log('whats new: passed');
