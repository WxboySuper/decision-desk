import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Game } from '../src/sim/engine';
import { generateScenario } from '../src/sim/generate';
import { Broadcast } from '../src/ui/Broadcast';
import { Ctx } from '../src/ui/store';
import '../src/ui/styles.css';
import '../src/ui/broadcast.css';
import '../src/ui/maps.css';
import '../src/ui/chamber.css';
import '../src/ui/presidential-totals.css';
const scenario=generateScenario({seed:'STATE-CALL-BOARDS',network:'Decision Desk',modes:{pres:true,sen:true,hou:true},assist:'rookie',playMode:'live'});
const game=new Game(scenario);
game.jumpTo(180);
for(const race of game.contests){if(race.closeT<=game.t&&race.state.charCodeAt(0)%3!==0)game.call(race.id,race.model?.winner??0);}
function Preview(){const [selected,select]=useState<string|null>(null);return <Ctx.Provider value={{game,mp:null,selected,select,view:'broadcast',setView:()=>{},openReport:()=>{},openSaves:()=>{}}}><main style={{height:'100dvh',display:'flex',alignItems:'center',justifyContent:'center',containerType:'size'}}><Broadcast game={game}/></main></Ctx.Provider>}
createRoot(document.getElementById('root')!).render(<Preview/>);
