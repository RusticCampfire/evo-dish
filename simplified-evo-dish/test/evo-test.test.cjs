"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {runEvolution}=require("../evo-test.cjs");
const {settingsFor} = require("../settings.cjs");
test("evolutionary score is reconstructed from the trace; seed is replayable",()=>{
  const opts={settings:settingsFor({setup:{founders:3, radius:1},params:{foodSupply:3,pelletsPerFood:2,suddenDeath:0,persistence:0,connectionCost:0,growthProbability:0}}),id:1,ticks:1000};
  const r=runEvolution(opts);
  assert.deepEqual(runEvolution(opts),r);
  assert.equal(r.ticks,1000);assert.equal(r.trace.length,1000);assert.equal(r.windows.length,2);
  assert.equal(r.seed,"adaptive-continuous-01");
  assert.equal(r.protocol,"adaptive-continuous-v1");
  assert.equal(r.settings.schemaVersion,8);
  const last=r.trace.slice(-r.measurementWindow);
  assert.equal(last.reduce((a,b)=>a+b[0],0),r.births);
  assert.equal(last.reduce((a,b)=>a+b[1],0),r.attempts);
  assert.equal(r.efficiency,r.attempts ? r.births/r.attempts : 0);
  assert.equal(r.totals.coefficientCopies,2*r.totals.births);
  assert.ok(r.totals.mutations <= r.totals.errorDraws);
  assert.equal(r.totals.births,r.totals.heightTightenings+r.totals.widthTightenings);
  assert.equal(r.totals.reproductionAttempts-r.totals.births,r.totals.heightWidenings+r.totals.widthWidenings);
  assert.notEqual(runEvolution({...opts,id:2,ticks:1}).seed,r.seed);
});
test("extinction or absence of attempts scores zero",()=>{
  const r=runEvolution({settings:{setup:{founders:1},params:{suddenDeath:1}},id:1,ticks:1000});
  assert.equal(r.extinct,true);assert.equal(r.ticks,1);assert.equal(r.efficiency,0);assert.equal(r.hatch,false);
  const empty=runEvolution({settings:{setup:{founders:0}},id:1,ticks:1000});
  assert.equal(empty.ticks,0);assert.equal(empty.efficiency,0);
});
