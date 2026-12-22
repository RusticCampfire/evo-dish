"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {makeRun, restore} = require("../../docs/run.mjs");
const {makeTimeline} = require("../../docs/timeline.mjs");
const {settingsFor, settingsFromFile} = require("../settings.cjs");
const {depositFood} = require("../../docs/simulation/space.mjs");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");

const small = {
  setup: {radius: 2, founders: 8},
  params: {foodSupply: 4, pelletsPerFood: 2, suddenDeath: 0.003},
  mutation: {factorInheritance: "retention"},
};
const json = value => JSON.parse(JSON.stringify(value));
function facts(run) {
  return structuredClone({
    state:run.sim.checkpoint(), totals:run.totals, history:run.history,
    latest:run.latest, peak:run.peak, sample:run.sample(), recent:run.recent,
    recentAttempts:run.recentAttempts, recentBirths:run.recentBirths,
  });
}
function edit(run) {
  switch (run.sim.tick) {
    case 0: run.tune({leap:.35}); break;
    case 64: run.tune({foodSupply:6}); run.tune({pelletsPerFood:10}); break;
    case 80: run.tune({foodSupply:2.05}); break;
    case 129: run.tune({reproductionCost:2.5}); break;
    case 240: run.tune({pelletsPerFood:.5}); break;
    case 278: run.tune({foodSupply:3.25}); break;
  }
}

test("fresh playback defaults and pellet size are independent of supply", () => {
  const html = readFileSync(join(__dirname,"../../docs/index.html"),"utf8");
  assert.match(html, /value="0" selected>Max/);
  assert.match(html, /value="500" selected>0.5 s/);
  assert.equal(settingsFor().params.pelletsPerFood, 10);
  assert.equal(settingsFromFile({schemaVersion:7,params:{}}).params.pelletsPerFood, 2);
  assert.equal(settingsFromFile({schemaVersion:8,params:{pelletsPerFood:2}}).params.pelletsPerFood, 2);
  assert.ok(!Object.hasOwn(settingsFor().params,"pelletCount"));
  for (const bad of [0,-1,Infinity,NaN,"2",Number.MIN_VALUE]) {
    assert.throws(()=>settingsFor({params:{pelletsPerFood:bad}}));
  }
  assert.throws(()=>settingsFor({params:{pelletCount:244}}));
  const random = {unit:()=>.5};
  for (const [density, amount, count] of [[2,122,244],[10,122,1220],[10,61,610],
    [.5,60,30],[10,0,0],[10,.04,1],[10,1.04,11],[100,.14,14],[.5,5,3]]) {
    const settings = settingsFor({params:{foodSupply:amount,pelletsPerFood:density}});
    const batch = [];
    assert.equal(depositFood(batch,amount,null,settings,random),count);
    for(const p of batch.slice(0,-1)) assert.ok(Math.abs(p.food-1/density)<1e-14);
    assert.ok(batch.every(p=>p.food>0 && p.food<=1/density+1e-12));
    assert.ok(Math.abs(batch.reduce((n,p)=>n+p.food,0)-amount)<1e-10);
  }
  const decoupled = supply => {
    const batch = [];
    const settings = settingsFor({params:{foodSupply:supply,pelletsPerFood:10}});
    depositFood(batch,1.4,{x:0,y:0,r:1},settings,random);
    assert.equal(batch.length,14);
    return batch;
  };
  assert.deepEqual(decoupled(0),decoupled(300));
});

test("checkpoint replay matches actual states before, at and after edits without advancing the live run", async () => {
  const run = await makeRun("timeline",small);
  const control = await makeRun("timeline",small);
  const timeline = await makeTimeline(run);
  const recorded = new Map();
  const ticks = [0,1,63,64,65,79,80,81,120,128,129,130,193,241,279,310];
  for (let t=0;t<=310;++t) {
    edit(run); edit(control);
    if (ticks.includes(t)) recorded.set(t,facts(run));
    if (t===310) break;
    run.step(); control.step(); timeline.remember();
  }
  assert.ok(timeline.cache.has(64));
  assert.equal(run.changes.filter(c=>c.tick===64).length,1);
  assert.throws(()=>timeline.begin(-1)); assert.throws(()=>timeline.begin(311));
  const save = json(run.save());
  for (const viewer of [timeline, await makeTimeline(await restore(save))]) {
    for (const target of [129,130,64,65,128,63,1,0,79,80,81,241,193,279,310,120,64]) {
      viewer.begin(target);
      while (!viewer.advance(-Infinity)) {} // exercise a one-tick time slice
      assert.deepEqual(facts(viewer.cursor), recorded.get(target));
    }
  }
  assert.deepEqual(json(run.save()), save);
  for(let i=0;i<5;i++) {run.step(); control.step();}
  assert.deepEqual(run.save(),control.save());
});

test("checkpoint thinning preserves old ticks, even outside the 5,000 tick chart",async()=>{
  const run = await makeRun("long", {setup:{founders:1,initialEnergy:0,biasLow:-1000,biasHigh:-1000},
    params:{foodSupply:0,connectionCost:0,suddenDeath:0,persistence:0,growthProbability:0}});
  const timeline = await makeTimeline(run, 270000);
  let old;
  for(let t=1;t<=5600;++t) {
    run.step(); timeline.remember();
    if(t===57) old=facts(run);
  }
  assert.ok(timeline.stride>64 && timeline.bytes<=timeline.budget);
  assert.ok(run.history[0].tick>57);
  timeline.begin(5100); timeline.advance(-Infinity);
  timeline.begin(57); timeline.advance();
  assert.deepEqual(facts(timeline.cursor),old);
  timeline.begin(5600); timeline.advance();
  assert.deepEqual(facts(timeline.cursor),facts(run));
});

test("v7 presets recover granularity and v0.8 runs retain their actual import boundary on re-save",async()=>{
  function legacy(params) {
    const {pelletsPerFood,...rest}=params;
    return {...rest,pelletCount:Math.round(params.foodSupply*pelletsPerFood)};
  }
  const old = await makeRun("compatibility", small);
  for (let i=0;i<8;i++) old.step();
  old.tune({pelletsPerFood:10});
  const saved = json(old.save());
  saved.engine=saved.state.engine="0.8.0"; saved.version=2;
  for(const s of [saved.initialSettings,saved.state.settings]) {
    s.schemaVersion=7; s.params=legacy(s.params);
  }
  for(const e of saved.changes) e.params=legacy(e.params);
  assert.equal(settingsFromFile(saved.state.settings).params.pelletsPerFood,10);
  const run=await restore(saved);
  const anchor=facts(run);
  assert.deepEqual(run.sim.entities,old.sim.entities);
  for(let i=0;i<13;i++) run.step();
  const next=await restore(json(run.save()));
  const viewer=await makeTimeline(next);
  assert.equal(viewer.first,8);
  assert.throws(()=>viewer.begin(7));
  viewer.begin(8);viewer.advance();assert.deepEqual(facts(viewer.cursor),anchor);
  viewer.begin(21);viewer.advance();assert.deepEqual(facts(viewer.cursor),facts(run));
});
