import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountChip } from '../src/ui/AccountChip';

// With no sign-in configured (or before /api/auth/me answers) the chip renders nothing.
assert.equal(renderToStaticMarkup(<AccountChip />), '', 'hidden when accounts are unavailable');
console.log('account chip ok');
