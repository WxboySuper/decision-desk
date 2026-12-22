import assert from 'node:assert/strict';
import { makeShuffle, nextIndex, previousIndex, reorder, removeIndex } from '../src/ui/local-music';
let checks=0;const ok=(v:unknown)=>{assert.ok(v);checks++;};
ok(nextIndex(1,[0,1,2])===2);ok(nextIndex(2,[0,1,2])===0);ok(previousIndex(0,[0,1,2])===2);
const shuffle=makeShuffle(5,2,()=>0.25);ok(shuffle.length===5);ok(new Set(shuffle).size===5);ok(shuffle[0]===2);
ok(reorder(['a','b','c'],0,2).join('')==='bca');const rm=removeIndex([0,1,2,3],2,1);ok(rm.current===1&&rm.order.join(',')==='0,1,2');
console.log(`local music tests passed (${checks} checks)`);
