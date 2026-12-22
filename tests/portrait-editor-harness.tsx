import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Portrait } from '../src/ui/Broadcast';
import { PortraitEditor } from '../src/ui/PortraitEditor';
import { loadPortraitAsset } from '../src/ui/portrait-store';
import type { Candidate } from '../src/sim/types';
import '../src/ui/styles.css';
import '../src/ui/desk-theme.css';
import '../src/ui/dark-mode.css';
import '../src/ui/broadcast.css';
const candidates = [
  {name:'Donald Trump',last:'Trump',party:'R'},
  {name:'Joe Biden',last:'Biden',party:'D'},
] as Candidate[];
for(const [index,file] of ['trump.jpg','biden.png'].entries()) localStorage.setItem(`decision-desk:portrait:${candidates[index].party}:${candidates[index].name}`,`/tests/assets/state-projection/${file}`);
function Preview(){
 const [editing,setEditing]=useState<Candidate|null>(null),[message,setMessage]=useState(''),[download,setDownload]=useState('');
 return <main style={{maxWidth:1100,margin:'auto',padding:'36px 24px',fontFamily:'Arial'}}>
 <small style={{letterSpacing:2,color:'#27a7e3'}}>LOCAL PREVIEW · NOT RELEASED</small><h1 style={{fontFamily:'ElectionReference',fontSize:46}}>PORTRAIT STUDIO</h1><p>Remove the background, check the edges, and use the cutout throughout the broadcast.</p>
 <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:24}}>{candidates.map(person=><section key={person.name}><h2>{person.name}</h2><div className="portrait-preview-broadcast" style={{height:420,position:'relative','--portrait-color':person.party==='R'?'#d9272c':'#079ada'} as any}><div style={{position:'absolute',inset:0}}><Portrait candidate={person} editable={false}/></div></div><button className="btn primary" style={{marginTop:16}} onClick={()=>setEditing(person)}>Edit {person.last} portrait</button></section>)}</div>
 <p role="status">{message}</p>{download&&<a href={download} download="portrait-cutout.png">Download this cutout</a>}<p><a href="/tests/call-graphic.html?case=reference&silent=1&inspect=1">See these portraits in the state projection →</a></p>
 {editing&&<PortraitEditor candidate={editing} onClose={()=>setEditing(null)} onSaved={async persistent=>{setMessage(persistent?'Saved. Both live results and projections now use this portrait.':'Kept for this session.');const asset=await loadPortraitAsset(editing);if(asset?.cutout)setDownload(URL.createObjectURL(asset.cutout));}}/>}
 </main>;
}
const style=document.createElement('style');style.textContent='.portrait-preview-broadcast>.bc-portrait,.portrait-preview-broadcast>div>.bc-portrait{width:100%;height:100%;background:transparent}.portrait-preview-broadcast .bc-portrait>img{object-fit:contain;object-position:center bottom}';document.head.append(style);
createRoot(document.getElementById('root')!).render(<StrictMode><Preview/></StrictMode>);
