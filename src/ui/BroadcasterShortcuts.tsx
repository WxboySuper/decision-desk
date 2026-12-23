import { useEffect, useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';
import { ACTION_LABEL, actionFor, comboFromEvent, conflicts, DEFAULT_KEYMAP, formatCombo, isTypingTarget, loadKeymap, resetKeymap, type ShortcutAction } from './broadcaster-keys';

export function useShortcuts(handlers: Partial<Record<ShortcutAction,()=>void>>, opts:{enabled?:boolean;keymap?:Record<ShortcutAction,string>}={}) {
 const {enabled=true,keymap}=opts;
 useEffect(()=>{if(!enabled)return;const listener=(e:KeyboardEvent)=>{if(e.defaultPrevented||isTypingTarget(e.target))return;const action=actionFor(e,keymap??loadKeymap());if(!action||!handlers[action])return;if((action==='take'||action==='takeGraphics'||action==='takeOff')&&e.repeat)return;e.preventDefault();handlers[action]?.();};window.addEventListener('keydown',listener,true);return()=>window.removeEventListener('keydown',listener,true);},[enabled,handlers,keymap]);
}
const groups:{title:string;actions:ShortcutAction[]}[]=[{title:'Air',actions:['playPause','take','takeGraphics','takeOff','holdGraphic','previousBoardPage','nextBoardPage','escape','autoFeed','inbox','readyNewest']},{title:'Views',actions:['viewPrep','viewDirector','viewRail','viewGraphics','viewAutofeed']},{title:'Graphics',actions:['pinned1','pinned2','pinned3','pinned4','pinned5','pinned6','pinned7','pinned8','pinned9']},{title:'Clock',actions:['runCountdown','skipClosing','ffVotes','ffClosing','slower','faster','cheatSheet']}];
export function KeyBadge({combo}:{combo:string}){return <kbd className="bks-badge">{formatCombo(combo)}</kbd>}
export type ShortcutRows={title:string;rows:{label:string;key:string}[]}[];
export function ShortcutCheatSheet({open,onClose,keymap,rows}:{open:boolean;onClose:()=>void;keymap?:Record<ShortcutAction,string>;rows?:ShortcutRows}){if(!open)return null;const sections:ShortcutRows=rows??groups.map(g=>({title:g.title,rows:g.actions.map(a=>({label:ACTION_LABEL[a],key:formatCombo(keymap![a])}))}));return <div className="bks-backdrop" role="presentation" onClick={onClose}><AccessibleDialog as="section" className="bks-sheet" ariaLabel="Keyboard shortcuts" onClose={onClose} onClick={e=>e.stopPropagation()}><header><h2>Keyboard shortcuts</h2><button type="button" onClick={onClose} aria-label="Close">×</button></header><div className="bks-groups">{sections.map(g=><section key={g.title}><h3>{g.title}</h3>{g.rows.map(row=><div className="bks-row" key={row.label}><span>{row.label}</span><kbd className="bks-badge">{row.key}</kbd></div>)}</section>)}</div></AccessibleDialog></div>}
export function ShortcutSettings({ keymap, onChange, onClose }: {
  keymap: Record<ShortcutAction, string>;
  onChange: (map: Record<ShortcutAction, string>) => void;
  onClose?: () => void;
}) {
  const [binding, setBinding] = useState<ShortcutAction | null>(null);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (binding) setBinding(null);
        else onClose?.();
      } else if (binding && !event.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onChange({ ...keymap, [binding]: comboFromEvent(event) });
        setBinding(null);
      }
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [binding, keymap, onChange, onClose]);
  return <div className="bks-bindings">
    {conflicts(keymap).map(conflict => <p className="bks-conflict" key={conflict.combo}>{formatCombo(conflict.combo)} is assigned more than once.</p>)}
    {(Object.keys(DEFAULT_KEYMAP) as ShortcutAction[]).map(action => <div className="bks-row" key={action}>
      <span>{ACTION_LABEL[action]}</span><KeyBadge combo={keymap[action]} />
      <button type="button" onClick={() => setBinding(action)}>{binding === action ? 'Press a key…' : 'Change'}</button>
    </div>)}
    <button type="button" onClick={() => { setBinding(null); onChange(resetKeymap()); }}>Reset to defaults</button>
  </div>;
}
