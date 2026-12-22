"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {Simulation} = require("../model.cjs");
const {settingsFor,settingsFromFile} = require("../settings.cjs");
const {reach,uniformPoint,displace,depositFood,feed,PelletIndex} = require("../../docs/simulation/space.mjs");
const {makeRun,restore} = require("../../docs/run.mjs");
const {Random} = require("../../docs/simulation/numerics.mjs");
const {readFileSync} = require("node:fs");
const {resolve} = require("node:path");
const rng = () => { const r = new Random(); r.reseed([11,23,2,9],[0,0,0,0]); return r; };
const close = (x,y,tol=1e-10)=>assert.ok(Math.abs(x-y)<=tol*Math.max(1,Math.abs(y)),x+" vs "+y);
const sum = ps=>ps.reduce((s,p)=>s+p.food,0);
const pt = (food,x=0,y=0)=>({x,y,food});
const actor=(id,energy=0,mass=1,x=0)=>({x,y:0,id,energy,mass,r:1});
function fixture(params={},setup={}) {
  return new Simulation({seed:"unit",settings:{
    setup:{founders:1,initialMass:10,initialEnergy:0,biasLow:-1000,biasHigh:-1000,weightRange:0,...setup},
    params:{leap:0,growthProbability:0,foodSupply:0,suddenDeath:0,persistence:0,connectionCost:0,...params}}});
}

test("v8 is isolated from hex settings and the Evoset reproduces all defaults",()=>{
  assert.deepEqual(settingsFromFile(JSON.parse(readFileSync(resolve(__dirname,'../../Continuous-01.evoset')))),settingsFor());
  for(const s of [{schemaVersion:6},{params:{intake:1}},{params:{foodMean:2}},{params:{leap:-1}},
    {params:{pelletCount:1.5}},{params:{pelletCount:0}},{setup:{radius:0}},{setup:{density:-1}}])
    assert.throws(()=>settingsFor(s));
});
test("uniform area, continuous founder positions, correct square-cube scaling",()=>{
  const r=rng();
  let total=0,x=0,y=0;
  for(let i=0;i<10000;i++){
    const p=uniformPoint(1,r); x+=p.x;y+=p.y;total+=p.x*p.x+p.y*p.y;
  }
  close(total/10000,.5,.015);close(x/10000,0,.02);close(y/10000,0,.02);
  const s=fixture({},{founders:30,radius:1.25});
  assert.ok(s.entities.every(e=>Math.hypot(e.x,e.y)<=1.25 && !("cell" in e)));
  close(reach(8,1),2*reach(1,1));close(reach(2,2),reach(1,1));
  assert.deepEqual(Object.keys(s.entities[0].genes),["b","wE"]);
});
test("wall stops a leap at first contact, permits inward motion and ignores excess distance",()=>{
  let p={x:3,y:0};
  assert.ok(displace(p,Math.PI/2,30,5));close(p.x,3);close(p.y,4);
  p={x:5,y:0};displace(p,0,5,5);assert.deepEqual(p,{x:5,y:0});
  displace(p,Math.PI,1,5);close(p.x,4);
  displace(p,Math.PI,1000,5);close(p.x,-5);
  const r=rng();
  for(let i=0;i<1000;i++){
    const a=uniformPoint(5,r), b={...a};
    displace(b,Math.PI*2*r.unit(),.5,5);
    assert.ok(Math.hypot(b.x,b.y)<=5+1e-14);
    assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<=.5+1e-14);
  }
});
test("uniform deposits use exact pellet count and cover fractional local returns within both discs",()=>{
  const ps=[],s=settingsFor({params:{foodSupply:15.73,pelletsPerFood:301/15.73}}),r=rng();
  assert.equal(depositFood(ps,0,null,s,r),0);
  assert.equal(depositFood(ps,15.73,null,s,r),301); close(sum(ps),15.73);
  for(const region of [{x:10,y:0,r:2},{x:0,y:8,r:14}]){
    ps.length=0;depositFood(ps,7.987,region,s,r);close(sum(ps),7.987);
    for(const p of ps) {
      assert.ok(Math.hypot(p.x,p.y)<=10);
      assert.ok(Math.hypot(p.x-region.x,p.y-region.y)<=region.r);
    }
  }
});
test("search index agrees with brute force including boundary pellets",()=>{
  const r=rng(),ps=[pt(2,1),pt(2,1+Number.EPSILON)];
  for(let i=0;i<400;i++)ps.push({...uniformPoint(10,r),food:1});
  const index=new PelletIndex(10,ps);
  for(let i=0;i<80;i++){
    const {x,y}=i?uniformPoint(10,r):{x:0,y:0},radius=i?r.unit()*4:1;
    const direct=ps.filter(p=>(x-p.x)**2+(y-p.y)**2<=radius**2);
    assert.deepEqual(new Set(index.within(x,y,radius)),new Set(direct));
  }
});
test("contested pellets split equally regardless of body mass, across multiple rounds",()=>{
  const s=settingsFor(), a=actor(1), b=actor(2,0,4);
  const ps=[pt(6)];
  const stats=feed([a,b],ps,s,rng());
  assert.deepEqual([a.energy,b.energy,ps.length,stats.contestedClaims],[3,3,0,2]);
  a.energy=7; b.energy=0;ps.push(pt(6));
  const result=feed([b,a],ps,s,rng());
  assert.deepEqual([a.energy,b.energy,ps.length,result.feedingRounds],[8,5,0,2]);
  b.energy=31;ps.push(pt(6));feed([a,b],ps,s,rng());assert.equal(ps[0].food,5);
});
test("simultaneous independent choices, no distance priority, no observer or order effect",()=>{
  const s=settingsFor({params:{energyPerFood:2}}),r=rng();
  const a=actor(1,7),b=actor(2,5);
  const ps=[pt(.25,0),pt(4,1),pt(2,3)];
  const pair=structuredClone([a,b]), copy=structuredClone(ps);
  const first=feed([a,b],ps,s,r);
  const second=feed([pair[1],pair[0]],copy,s,rng());
  assert.deepEqual([a,b],pair);assert.deepEqual(ps,copy);assert.deepEqual(first,second);
  close(sum(ps),4.25);close(first.foodConsumed,2);
  assert.equal(ps.at(-1).food,2);
  const food=[pt(1,0),pt(1,1)];feed([actor(1,7)],food,s,{unit:()=>.99});
  close(food[0].food,1);close(food[1].food,.5);
});
test("tiny positive remainders persist without a cutoff",()=>{
  const ps=[pt(1),pt(1e-16,3)];
  feed([actor(1,7+1e-12)],ps,settingsFor(),rng());
  assert.ok(ps[0].food>0 && ps[0].food<2e-12);assert.equal(ps[1].food,1e-16);
});
test("no stirring, no intake cap, remote pellets persist at their original coordinates",()=>{
  const s=fixture();
  const a=s.entities[0];a.x=a.y=0;s.pellets=[pt(20,a.r),pt(10,a.r+.001)];
  const row=s.step();assert.equal(row.foodConsumed,20);assert.equal(a.energy,20);
  assert.equal(row.stirs,0);s.step();assert.deepEqual(s.pellets,[pt(10,a.r+.001)]);
});
test("stirring moves a survivor for free and feeds only at its destination",()=>{
  const s=fixture({leap:3}),a=s.entities[0];a.x=a.y=0;
  const start=s.checkpoint();
  s.step();close(Math.hypot(a.x,a.y),3);assert.equal(a.energy,0);
  s.restore(start);s.pellets=[pt(1),pt(3,a.x,a.y)];
  s.step();assert.equal(s.entities[0].energy,3);assert.deepEqual(s.pellets,[pt(1)]);
});
test("division starts coincident, new radii, no immediate newborn action or consumption of lost mass",()=>{
  const s=fixture({growthProbability:1,divisionLoss:.2},{biasLow:1000,biasHigh:1000,initialEnergy:12});
  const a=s.entities[0], radius=a.r;const row=s.step(),b=s.entities[1];
  assert.equal(row.births,1);assert.equal(row.growths,0);
  assert.equal(row.foodConsumed,0);close(row.foodRecycled,2);close(s.foodStock,2);
  assert.equal(b.bornAt,1);assert.equal(b.parentId,a.id);
  for(const e of [a,b]){close(e.mass,4);close(e.energy,5);close(e.r,reach(4,1));}
  assert.equal(a.x,b.x);assert.equal(a.y,b.y);assert.equal(b.generation,1);
  assert.ok(s.pellets.every(p=>Math.hypot(p.x-a.x,p.y-a.y)<=radius));
});
test("growth updates radius, failure fee leaves growth eligible",()=>{
  const s=fixture({reproductionCost:15,growthProbability:1},{initialEnergy:10,biasLow:1000,biasHigh:1000});
  const row=s.step(),a=s.entities[0];
  assert.equal(row.reproductionAttempts,1);assert.equal(row.births,0);assert.equal(row.growths,1);
  close(a.mass,11);close(a.r,reach(11,1));close(a.energy,10-.15-1.2);
});
test("both kinds of death return body mass locally only at finalization",()=>{
  for(const params of [{suddenDeath:1},{persistence:.1}]){
    const s=fixture({...params,foodPerMass:1.5});
    const {x,y,r}=s.entities[0], row=s.step();assert.equal(s.entities.length,0);
    assert.equal(row.foodConsumed,0);close(s.foodStock,15);
    assert.ok(s.pellets.every(p=>Math.hypot(p.x-x,p.y-y)<=r));
  }
});
test("food balance and action accounting hold at every tick",()=>{
  const s=new Simulation({seed:"qa",settings:{params:{foodSupply:31.17,pelletsPerFood:89/31.17}}});
  for(let i=0;i<60;i++){
    const before=s.foodStock,count=s.entities.length,row=s.step();
    close(before+row.foodProduced+row.foodRecycled-row.foodConsumed,s.foodStock);
    assert.equal(count+row.births-row.suddenDeaths-row.persistenceDeaths,row.population);
    assert.ok(s.entities.every(e=>e.energy>=0 && e.energy<=e.mass*8+1e-10 && e.mass>=s.minMass));
  }
});
test("serialized checkpoint with live edits continues exactly, including histories and all streams",async()=>{
  const r=await makeRun("restart",{mutation:{factorInheritance:"retention"}});
  for(let i=0;i<105;i++){ if(i===17)r.tune({leap:.33,reproductionCost:3}); r.step(); }
  const saved=JSON.parse(JSON.stringify(r.save()));
  const branch=await restore(saved);
  for(let i=0;i<18;i++){r.step();branch.step();}
  assert.deepEqual(branch.save(),r.save());assert.equal(saved.tick,105);
  branch.tune({foodSupply:0});branch.step();r.step();assert.notDeepEqual(branch.sim.pellets,r.sim.pellets);
  saved.state.pellets[0].x=100;await assert.rejects(restore(saved),/pellet/);
});
