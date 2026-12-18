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

test("schema-4 settings and Evosets keep zero floors when normalized", () => {
  const old = {schemaVersion: 4, setup: {}, params: {}, mutation: {height: .0001, width: .1}};
  const wrapped = {format: "simplified-evo-dish-preset", version: 4, name: "Old preset", settings: old};
  const modern = settingsFromFile(old);
  assert.equal(modern.schemaVersion, 5);
  assert.equal(modern.mutation.minHeight, 0);
  assert.equal(modern.mutation.minWidth, 0);
  assert.deepEqual(settingsFromFile(wrapped), modern);
  assert.deepEqual(new Simulation({settings: old, seed: "old"}).entities[0].mutation, {height: .0001, width: .1});
});

test("the two floors accept zero and reject values outside their domains", () => {
  assert.doesNotThrow(() => settingsFor({mutation: {minHeight: 0, minWidth: 0}}));
  assert.throws(() => settingsFor({mutation: {minHeight: 1.01}}), /minHeight/);
  assert.throws(() => settingsFor({mutation: {minHeight: -1}}), /minHeight/);
  assert.throws(() => settingsFor({mutation: {minWidth: -1}}), /minWidth/);
  assert.throws(() => settingsFor({mutation: {minWidth: Infinity}}), /minWidth/);
});
