"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {Simulation} = require("../model.cjs");
const {settingsFor, settingsFromFile} = require("../settings.cjs");

test("the new defaults clamp each founder's mutation rectangle independently", () => {
  const settings = settingsFor({mutation: {height: .0001, width: .1}});
  assert.equal(settings.mutation.minHeight, .001);
  assert.equal(settings.mutation.minWidth, .3);
  const sim = new Simulation({settings, seed: "floor-founders"});
  for (const entity of sim.entities) assert.deepEqual(entity.mutation, {height: .001, width: .3});
  assert.notEqual(sim.entities[0].mutation, sim.entities[1].mutation);
});

test("old hex settings and presets cannot silently change spatial models", () => {
  for (const version of [4,5,6]) {
    const old = {schemaVersion:version, setup:{}, params:{}, mutation:{}};
    const wrapped = {format:"simplified-evo-dish-preset",version,name:"Hex",settings:old};
    assert.throws(() => settingsFromFile(old), /continuous-space/);
    assert.throws(() => settingsFromFile(wrapped), /continuous-space/);
  }
});

test("the two floors accept zero and reject values outside their domains", () => {
  assert.doesNotThrow(() => settingsFor({mutation: {minHeight: 0, minWidth: 0}}));
  assert.throws(() => settingsFor({mutation: {minHeight: 1.01}}), /minHeight/);
  assert.throws(() => settingsFor({mutation: {minHeight: -1}}), /minHeight/);
  assert.throws(() => settingsFor({mutation: {minWidth: -1}}), /minWidth/);
  assert.throws(() => settingsFor({mutation: {minWidth: Infinity}}), /minWidth/);
});

test("both simulators read compatible presets without exposing a choice of recipient", () => {
  const hex = require("../../docs/hex/simulation/settings.mjs");
  for (const api of [{settingsFor, settingsFromFile}, hex]) {
    const current = api.settingsFor();
    assert.ok(!Object.hasOwn(current.mutation, "tightening"));
    const old = structuredClone(current);
    old.mutation.tightening = "daughter-only";
    assert.deepEqual(api.settingsFromFile(old), current);
    old.mutation.tightening = "shared";
    assert.throws(() => api.settingsFromFile(old), /retired division rule/);
    assert.throws(() => api.settingsFor({mutation:{tightening:"shared"}}), /Unknown/);
  }
  const {reproduce} = require("../../docs/hex/simulation/mutation.mjs");
  const rect = {height:1,width:2}, genes = {b:-2,wE:3};
  const {parentRectangle,childRectangle,childGenes} = reproduce(genes,rect,
    hex.settingsFor().mutation,true,{unit:()=>.75},require("../../docs/hex/simulation/model.mjs").counters());
  assert.deepEqual(genes, {b:-2,wE:3});
  assert.deepEqual(parentRectangle, {height:1,width:2});
  assert.deepEqual(childRectangle, {height:1,width:2/1.1});
  assert.deepEqual(childGenes, {b:-4,wE:6});
});
