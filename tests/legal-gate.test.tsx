import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { LEGAL_KEY, LEGAL_VERSION, LegalGate, hasAccepted, recordAcceptance } from '../src/ui/LegalGate';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

const store = mem();
assert.equal(hasAccepted(store), false, 'a new visitor has not accepted');
recordAcceptance(store, LEGAL_VERSION, new Date('2026-11-23T12:00:00Z'));
assert.equal(hasAccepted(store), true);
assert.equal(JSON.parse(store.m.get(LEGAL_KEY)!).version, LEGAL_VERSION, 'the accepted version is stored');
assert.equal(hasAccepted(store, '2027-01-01'), false, 'a new version of the terms asks again');
assert.equal(hasAccepted(null), false, 'no storage means the screen shows every visit');
store.m.set(LEGAL_KEY, 'not json');
assert.equal(hasAccepted(store), false, 'corrupt data asks again');
assert.doesNotThrow(() => recordAcceptance({ getItem: () => null, setItem: () => { throw new Error('denied'); } }), 'storage failure does not break the page');

// First render (no localStorage in node): the gate shows and the app does not.
const html = renderToStaticMarkup(<LegalGate><div id="app">APP</div></LegalGate>);
assert.ok(html.includes('Agree and continue') && html.includes('/terms') && html.includes('/privacy') && html.includes('13 years old'));
assert.ok(html.includes('disabled'), 'the agree button starts disabled until the box is checked');
assert.ok(!html.includes('APP'), 'the app is not rendered before agreement');
console.log('legal gate ok');
