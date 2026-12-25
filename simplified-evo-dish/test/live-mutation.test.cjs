"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {makeRun, restore} = require("../../docs/run.mjs");
const {makeTimeline} = require("../../docs/timeline.mjs");
const {counters} = require("../../docs/simulation/model.mjs");
const json = x => JSON.parse(JSON.stringify(x));
const factors = {widenHeight: 1.5, widenWidth: 3, tightenHeight: 2, tightenWidth: 4};

test("live minimums only lift values below each floor, with no tick or random draws", async () => {
  const run = await makeRun("floors", {setup:{founders:3}});
  const entities = run.sim.entities;
  entities[0].mutation = {height:.2, width:5};
  entities[1].mutation = {height:.8, width:.5};
  const before = run.sim.checkpoint(), earlier = run.fork();
  const expected = structuredClone(before);
  Object.assign(expected.settings.mutation, {minHeight:.6, minWidth:3});
  const lifted = [{height:.6,width:5},{height:.8,width:3},{height:.6,width:3}];
  expected.entities.forEach((e,i) => {e.mutation = lifted[i];});
  run.tune({}, {minHeight:.6, minWidth:3});
  assert.deepEqual(run.sim.checkpoint(), expected);
  assert.deepEqual(earlier.sim.checkpoint(), before);
  assert.deepEqual(run.history[0], run.sample());
  run.tune({}, {minHeight:0, minWidth:0});
  assert.deepEqual(entities.map(e => e.mutation), lifted);
  assert.equal(run.sim.tick, 0);
});

test("the next copying event uses the new bounds and all four fixed factors", async () => {
  for (const [success, axis, expected] of [
    [false, "height", {height:.75,width:4}], [false, "width", {height:.5,width:12}],
    [true, "height", {height:.25,width:4}], [true, "width", {height:.5,width:1}],
  ]) {
    const run = await makeRun("factors", {mutation:{height:.01,width:.4}});
    const parent = run.sim.entities[0];
    run.tune({}, {minHeight:.5,minWidth:4});
    run.tune({}, {...factors,minHeight:.01,minWidth:.3});
    if (!success) parent.energy = 0;
    let event;
    run.sim.onAttempt = value => {event = value;};
    const draws = [axis === "height" ? .2 : .8, .9, .9];
    run.sim.random = {unit: () => draws.shift()};
    const child = run.sim.divide(parent, counters());
    assert.equal(event.success,success);
    assert.deepEqual(parent.mutation,success ? {height:.5,width:4} : expected);
    if (success) {
      assert.deepEqual(event.child.copying,{height:.5,width:4});
      assert.deepEqual(child.mutation, expected);
    }
  }
});

test("an invalid edit changes nothing and inherited factors remain individual", async () => {
  for (const factorInheritance of ["relative","retention","log"]) {
    const run = await makeRun("inherit", {mutation:{factorInheritance}});
    run.step();
    const before = run.save();
    for (const mutation of [{minHeight:1.1},{minWidth:-1},{tightening:"shared"},
      {height:.8},{width:1},{factorInheritance:"fixed"},factors]) {
      assert.throws(() => run.tune({leap:0},mutation));
      assert.deepEqual(run.save(),before);
    }
    run.tune({}, {minHeight:1,minWidth:5});
    assert.deepEqual(run.sim.entities.map(e=>e.factors),before.state.entities.map(e=>e.factors));
    assert.deepEqual((await restore(json(run.save()))).save(),run.save());
  }
  const fixed = await makeRun("invalid", {});
  assert.throws(()=>fixed.tune({}, {minHeight:1,widenWidth:.9}));
  assert.equal(fixed.tune({}, {tightenWidth:1.1}),false);
  assert.equal(fixed.changes.length,0);
  assert.equal(fixed.sim.entities[0].mutation.height,.55);
});

test("replay includes multiple paused edits at tick zero, a cached tick and a chart sample", async () => {
  const run = await makeRun("intervention", {setup:{radius:2,founders:8},
    params:{foodSupply:4, pelletsPerFood:2, suddenDeath:0}});
  const timeline = await makeTimeline(run);
  const states = new Map();
  function facts(r) {
    return {state:r.sim.checkpoint(), history:structuredClone(r.history), sample:r.sample(), totals:{...r.totals}};
  }
  for (let t=0;t<=83;t++) {
    if (t===0 || t===64 || t===80) {
      run.tune({}, {minHeight:1, minWidth:3+t});
      run.tune({leap:.2});
      run.tune({}, {minHeight:.001, minWidth:.3, ...factors});
      assert.ok(run.sim.entities.length);
      assert.ok(run.sim.entities.every(e => e.mutation.height===1 && e.mutation.width>=3+t));
      if (t%10===0) assert.deepEqual(run.history.at(-1),run.sample());
    }
    if ([0,1,63,64,65,79,80,81,83].includes(t)) states.set(t,facts(run));
    if (t!==83) { run.step(); timeline.remember(); }
  }
  const saved = json(run.save());
  assert.equal(saved.version,4);
  assert.deepEqual(saved.changes.map(c=>c.tick),[0,64,80]);
  const restored = await restore(saved);
  for (const viewer of [timeline, await makeTimeline(restored)]) {
    for (const t of [64,63,65,0,1,79,80,81,83,64,80]) {
      viewer.begin(t);
      viewer.advance();
      assert.deepEqual(facts(viewer.cursor),states.get(t));
    }
  }
  assert.deepEqual(run.save(),restored.save());
  for (let i=0;i<5;i++) {run.step();restored.step();}
  assert.deepEqual(run.save(),restored.save());
  const invalid = json(saved);
  invalid.changes[0].mutationEdits[0].height = 1;
  await assert.rejects(restore(invalid),/change live/);
  invalid.changes[0].mutationEdits = [];
  await assert.rejects(restore(invalid),/mutation history/);
  assert.equal((await restore(json((await makeRun("prior",{})).save()))).save().version,3);
});

test("prior default runs load without a selector and incompatible histories are rejected", async () => {
  const run = await makeRun("previous", {});
  run.step();
  run.tune({}, {minHeight: .2});
  const old = json(run.save());
  old.engine = old.state.engine = "0.9.0";
  const edit = old.changes[0].mutationEdits[0];
  const records = [old.initialSettings.mutation, old.state.settings.mutation, edit];
  for (const record of records) record.tightening = "daughter-only";
  const restored = await restore(old);
  assert.deepEqual(restored.save(), run.save());
  restored.step();
  run.step();
  assert.deepEqual(restored.save(), run.save());
  for (const record of records) {
    record.tightening = "shared";
    await assert.rejects(restore(old), /retired division rule/);
    record.tightening = "daughter-only";
  }
  assert.throws(() => run.tune({}, {tightening:"daughter-only"}), /change live/);
});

test("even at 100% error probability only the daughter receives mutations and a tighter rectangle", async () => {
  const run = await makeRun("preservation", {mutation:{height:1,width:2}});
  const parent = run.sim.entities[0];
  parent.genes = {b:-2,wE:3};
  const draws = [.25,.75,.75];
  run.sim.random = {unit: () => draws.shift()};
  const child = run.sim.divide(parent,counters());
  assert.deepEqual(parent.genes,{b:-2,wE:3});
  assert.deepEqual(parent.mutation,{height:1,width:2});
  assert.deepEqual(child.genes,{b:-4,wE:6});
  assert.deepEqual(child.mutation,{height:1/1.1,width:2});
  assert.equal(draws.length,0);
});
