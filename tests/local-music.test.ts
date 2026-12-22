import assert from 'node:assert/strict';
// The panel clears its file input as soon as it calls add, which empties the live FileList. The files must survive.
const added: unknown[] = [];
const request = <T>(result: T) => { const r: any = { result }; queueMicrotask(() => r.onsuccess?.()); return r; };
const fakeDb = { transaction: () => { const tx: any = { objectStore: () => ({ add: (v: unknown) => added.push(v), getAll: () => request([...added]) }) }; setTimeout(() => tx.oncomplete?.(), 0); return tx; } };
(globalThis as any).indexedDB = { open: () => request(fakeDb) };
const { localMusic, makeShuffle, nextIndex, previousIndex, reorder, removeIndex } = await import('../src/ui/local-music');
let checks=0;const ok=(v:unknown)=>{assert.ok(v);checks++;};
ok(nextIndex(1,[0,1,2])===2);ok(nextIndex(2,[0,1,2])===0);ok(previousIndex(0,[0,1,2])===2);
const shuffle=makeShuffle(5,2,()=>0.25);ok(shuffle.length===5);ok(new Set(shuffle).size===5);ok(shuffle[0]===2);
ok(reorder(['a','b','c'],0,2).join('')==='bca');const rm=removeIndex([0,1,2,3],2,1);ok(rm.current===1&&rm.order.join(',')==='0,1,2');
const picked = [{ name: 'a.mp3', type: 'audio/mpeg', size: 1 }] as unknown as File[];
const adding = localMusic.add(picked);
picked.length = 0;
await adding;
assert.equal(added.length, 1, 'picked files are lost when the input is cleared');checks++;
console.log(`local music tests passed (${checks} checks)`);
