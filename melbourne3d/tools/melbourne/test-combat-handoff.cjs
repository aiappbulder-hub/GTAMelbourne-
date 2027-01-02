// Deterministic fixture for the Peace Talks cut-to-play grace and initial AI state.
const assert=require('node:assert/strict');
(async()=>{
 const {PEACE_TALKS_GRACE:sec,controlGraceLeft:remaining,preparePeaceTalksCast:setup}
   = await import('../../js/story/combat-handoff.js');
 const peace={controlGrace:sec};
 assert.equal(remaining({},0),0);assert.equal(remaining(null,0),0);
 assert.equal(remaining(peace,undefined),3.5);assert.equal(remaining(peace,-4),3.5);
 for(let t=0;t<3.5;t+=.1)assert(remaining(peace,t)>0);
 assert.equal(remaining(peace,3.5),0);assert.equal(remaining(peace,200),0);
 const actors=Array.from({length:5},(_,i)=>({id:i,react:0,hp:90,placed:true}));
 assert.equal(setup(actors),actors);
 assert(actors.every((a,i)=>a.react===.55+i*.55&&a.dmgScale===.65&&a.hp===90&&a.placed));
 // The staggered reaction clocks begin only after the shared game hold-fire gate releases.
 const arrivals=actors.map(a=>sec+a.react);
 assert(arrivals[0]>=4&&arrivals.at(-1)>6&&new Set(arrivals).size===5);
 // Simulate the game grace on a low-health player: arbitrary damage is ignored
 // until controls have been available for the full interval.
 let health=6;
 for(let t=0;t<3.5;t+=.1)if(!remaining(peace,t))health-=10;
 assert.equal(health,6);
 console.log('PASS: R8-only 3.5s gameplay-clock grace, staggered activation, unchanged cast HP/state, no damage during grace in fixture');
})().catch(e=>{console.error(e);process.exit(1)});
