export type ShortcutAction = 'playPause' | 'take' | 'takeGraphics' | 'takeOff' | 'holdGraphic' | 'previousBoardPage' | 'nextBoardPage' | 'escape' | 'pinned1' | 'pinned2' | 'pinned3' | 'pinned4' | 'pinned5' | 'pinned6' | 'pinned7' | 'pinned8' | 'pinned9' | 'viewPrep' | 'viewDirector' | 'viewRail' | 'viewGraphics' | 'viewAutofeed' | 'autoFeed' | 'inbox' | 'readyNewest' | 'runCountdown' | 'skipClosing' | 'ffVotes' | 'ffClosing' | 'slower' | 'faster' | 'cheatSheet';

export const DEFAULT_KEYMAP: Record<ShortcutAction, string> = {
  playPause:'Space', take:'Enter', takeGraphics:'Shift+Enter', takeOff:'Backspace', holdGraphic:'KeyH', escape:'Escape',
  previousBoardPage:'BracketLeft', nextBoardPage:'BracketRight',
  pinned1:'Digit1',pinned2:'Digit2',pinned3:'Digit3',pinned4:'Digit4',pinned5:'Digit5',pinned6:'Digit6',pinned7:'Digit7',pinned8:'Digit8',pinned9:'Digit9',
  viewPrep:'F1',viewDirector:'F2',viewRail:'F3',viewGraphics:'F4',viewAutofeed:'F5',autoFeed:'KeyA',inbox:'KeyN',readyNewest:'KeyR',runCountdown:'KeyC',skipClosing:'KeyS',ffVotes:'KeyF',ffClosing:'Shift+KeyF',slower:'Comma',faster:'Period',cheatSheet:'Shift+Slash'
};
export const ACTION_LABEL: Record<ShortcutAction,string> = {
 playPause:'Play / pause',take:'TAKE everything',takeGraphics:'Take graphics only',takeOff:'Take on-air graphic off',holdGraphic:'Hold / release graphic timer',escape:'Close / clear',
 previousBoardPage:'Previous board page',nextBoardPage:'Next board page',
 pinned1:'Ready pinned item 1',pinned2:'Ready pinned item 2',pinned3:'Ready pinned item 3',pinned4:'Ready pinned item 4',pinned5:'Ready pinned item 5',pinned6:'Ready pinned item 6',pinned7:'Ready pinned item 7',pinned8:'Ready pinned item 8',pinned9:'Ready pinned item 9',
 viewPrep:'Prep view',viewDirector:'Director view',viewRail:'Rail view',viewGraphics:'Graphics view',viewAutofeed:'Auto feed view',autoFeed:'Put auto feed on air',inbox:'Open What’s happening',readyNewest:'Ready newest unread item',runCountdown:'Run poll countdown',skipClosing:'Skip poll closing',ffVotes:'Fast-forward to next votes',ffClosing:'Fast-forward to next poll closing',slower:'Slower',faster:'Faster',cheatSheet:'Show keyboard shortcuts'
};
export function comboFromEvent(e: Pick<KeyboardEvent,'code'|'key'|'shiftKey'|'ctrlKey'|'altKey'|'metaKey'>): string {
 const parts:string[]=[]; if(e.ctrlKey)parts.push('Ctrl');if(e.altKey)parts.push('Alt');if(e.metaKey)parts.push('Meta');if(e.shiftKey)parts.push('Shift');
 const code=e.code || e.key;
 if(code==='Space'||e.key===' ') parts.push('Space'); else if(code==='Enter'||e.key==='Enter')parts.push('Enter'); else if(code==='Escape'||e.key==='Escape')parts.push('Escape'); else if(code==='Backspace'||e.key==='Backspace')parts.push('Backspace'); else if(code==='Slash'||e.key==='/')parts.push('Slash'); else if(code==='Comma'||e.key===',')parts.push('Comma'); else if(code==='Period'||e.key==='.')parts.push('Period'); else parts.push(code);
 if (code === '[') parts[parts.length - 1] = 'BracketLeft';
 if (code === ']') parts[parts.length - 1] = 'BracketRight';
 return parts.join('+');
}
export function actionFor(e: KeyboardEvent, keymap: Record<ShortcutAction,string>): ShortcutAction|undefined { const combo=comboFromEvent(e); return (Object.keys(keymap) as ShortcutAction[]).find(a=>keymap[a]===combo); }
export function isTypingTarget(target: EventTarget|null): boolean { if(!(target instanceof Element))return false; return !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'); }
export function formatCombo(combo:string):string { return combo.replace(/Key([A-Z])/g,'$1').replace(/Digit([0-9])/g,'$1').replace('Slash','/').replace('Comma',',').replace('Period','.').replace('BracketLeft','[').replace('BracketRight',']').replace('Shift+/','?'); }
export function conflicts(keymap: Record<ShortcutAction,string>): Array<{combo:string;actions:ShortcutAction[]}> { const groups=new Map<string,ShortcutAction[]>(); for(const action of Object.keys(keymap) as ShortcutAction[]){const combo=keymap[action];if(!combo)continue;groups.set(combo,[...(groups.get(combo)||[]),action]);}return [...groups].filter(([,actions])=>actions.length>1).map(([combo,actions])=>({combo,actions})); }
const STORAGE_KEY='decision-desk:broadcaster:keys';
export function loadKeymap():Record<ShortcutAction,string>{try{const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return {...DEFAULT_KEYMAP};const parsed=JSON.parse(raw);const result={...DEFAULT_KEYMAP};for(const k of Object.keys(DEFAULT_KEYMAP) as ShortcutAction[])if(typeof parsed?.[k]==='string')result[k]=parsed[k];return result;}catch{return {...DEFAULT_KEYMAP};}}
export function saveKeymap(keymap:Record<ShortcutAction,string>):void{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(keymap));}catch{/* Session only. */}}
export function resetKeymap():Record<ShortcutAction,string>{const fresh={...DEFAULT_KEYMAP};saveKeymap(fresh);return fresh;}
