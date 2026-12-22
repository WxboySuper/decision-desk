import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ACTION_LABEL, actionFor, comboFromEvent, conflicts, DEFAULT_KEYMAP, formatCombo, isTypingTarget, loadKeymap, resetKeymap, saveKeymap, type ShortcutAction } from '../src/ui/broadcaster-keys';
import { ShortcutCheatSheet } from '../src/ui/BroadcasterShortcuts';

function event(code:string, extra:Partial<KeyboardEvent>={}){return {code,key:code==='Space'?' ':code,shiftKey:false,ctrlKey:false,altKey:false,metaKey:false,...extra} as KeyboardEvent;}
assert.equal(comboFromEvent(event('KeyF')),'KeyF');assert.equal(comboFromEvent(event('KeyF',{shiftKey:true})),'Shift+KeyF');assert.equal(comboFromEvent(event('F3')),'F3');assert.equal(comboFromEvent(event('Space')),'Space');assert.equal(formatCombo('Shift+Slash'),'?');
assert.deepEqual(conflicts(DEFAULT_KEYMAP),[]);assert.equal(actionFor(event('Enter'),DEFAULT_KEYMAP),'take');assert.equal(actionFor(event('KeyF',{shiftKey:true}),DEFAULT_KEYMAP),'ffClosing');
assert.equal(actionFor(event('BracketLeft'), DEFAULT_KEYMAP), 'previousBoardPage');
assert.equal(actionFor(event('BracketRight'), DEFAULT_KEYMAP), 'nextBoardPage');
assert.equal(formatCombo(DEFAULT_KEYMAP.previousBoardPage), '[');
assert.equal(formatCombo(DEFAULT_KEYMAP.nextBoardPage), ']');
class FakeElement { constructor(private selector:string){} closest(query:string){return query.includes(this.selector)?this:null;} }
Object.defineProperty(globalThis,'Element',{configurable:true,value:FakeElement});
assert.equal(isTypingTarget(new FakeElement('input') as unknown as EventTarget),true);assert.equal(isTypingTarget(new FakeElement('button') as unknown as EventTarget),false);
const store=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)}});
const changed={...DEFAULT_KEYMAP,take:'KeyT'};saveKeymap(changed);assert.equal(loadKeymap().take,'KeyT');store.set('decision-desk:broadcaster:keys',JSON.stringify({...changed,unknown:'KeyZ'}));assert.equal(loadKeymap().take,'KeyT');assert.equal((loadKeymap() as any).unknown,undefined);assert.equal(resetKeymap().take,DEFAULT_KEYMAP.take);
const html=renderToStaticMarkup(createElement(ShortcutCheatSheet,{open:true,onClose:()=>{},keymap:DEFAULT_KEYMAP}));for(const label of Object.values(ACTION_LABEL))assert.ok(html.includes(label),`missing ${label}`);
console.log('broadcaster shortcuts: ok');
