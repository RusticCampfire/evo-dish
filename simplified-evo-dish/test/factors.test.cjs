"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {Simulation, counters} = require("../model.cjs");
const {settingsFor, settingsFromFile} = require("../settings.cjs");
const {factorKeys, initialFactors, inheritFactors, factorMedians} = require("../../docs/simulation/factors.mjs");
const {reproduce} = require("../../docs/simulation/mutation.mjs");

const custom = {widenHeight: 1.2, widenWidth: 1.5, tightenHeight: 2, tightenWidth: 4};
const rectangle = {height: .5, width: 4};
const genes = {b: -2, wE: 3};
const ones = {widenHeight: 1, widenWidth: 1, tightenHeight: 1, tightenWidth: 1};

function draws(...values) {
  return {unit() { assert.ok(values.length, "unexpected random draw"); return values.shift(); }};
}

test("all four response factors start equal and can be set independently", () => {
  const {mutation} = settingsFor();
  assert.equal(mutation.factorInheritance, "fixed");
  for (const key of factorKeys) {
    assert.equal(mutation[key], 1.1);
    for (const bad of [0, .9, Infinity, NaN, "1.1", null])
      assert.throws(() => settingsFor({mutation: {[key]: bad}}), new RegExp(key));
  }
  assert.throws(() => settingsFor({mutation: {factorInheritance: "typo"}}), /factorInheritance/);
  const individual = settingsFor({mutation: custom});
  assert.deepEqual(initialFactors(individual.mutation), custom);
  assert.deepEqual(settingsFromFile(JSON.parse(JSON.stringify(individual))), individual);
  assert.deepEqual(settingsFromFile({format: "evo-dish-continuous-preset", version: 8,
    name: "four", settings: individual}), individual);
  assert.throws(() => settingsFromFile({schemaVersion: 7, mutation: {factor: 1.2}}), /Unknown/);
  assert.throws(() => settingsFromFile({schemaVersion: 5, mutation: custom}), /continuous-space settings v7/);
  assert.throws(() => settingsFor({mutation: {...custom, factor: 1.2}}), /Unknown/);
});

test("each outcome and axis uses just its own factor, including inherited overrides", () => {
  for (const [success, draw, expected] of [
    [false, .1, {height: .6, width: 4}], [false, .7, {height: .5, width: 6}],
    [true, .1, {height: .25, width: 4}], [true, .7, {height: .5, width: 1}],
  ]) {
    for (const inherited of [false, true]) {
      const opts = settingsFor({mutation: inherited ? {} : custom}).mutation;
      const event = reproduce(genes, rectangle, opts, success, draws(draw,.8,.9), counters(), inherited ? custom : undefined);
      assert.deepEqual(event.parentRectangle, success ? rectangle : expected);
      assert.deepEqual(event.childRectangle, success ? expected : undefined);
    }
    const stats = counters();
    const held = reproduce(genes, rectangle, settingsFor({mutation: ones}).mutation,
      success, draws(draw,.8,.9), stats);
    assert.deepEqual(held.parentRectangle, rectangle);
    if (success) assert.deepEqual(held.childRectangle, rectangle);
    assert.equal(stats.mutationRangeLimits, 0);
  }
});

test("lineages inherit responses independently and preserve disabled responses", () => {
  const parent = {...ones, widenHeight: 2, widenWidth: 2};
  for (const mode of ["relative","log","retention"]) {
    const child = inheritFactors(parent, {height: .5, width: 1}, mode, draws(.1, .25, .6));
    assert.notEqual(child, parent);
    assert.equal(child.widenHeight, mode === "relative" ? 1.5 : mode === "log" ? 1 + Math.SQRT1_2 : 1/.75);
    assert.equal(child.widenWidth, 2);
    assert.equal(child.tightenWidth, 1);
    assert.equal(child.tightenHeight, 1);
    assert.equal(parent.widenHeight, 2);
    const large = inheritFactors({...parent, widenHeight: Number.MAX_VALUE},
      {height: 1, width: Number.MAX_VALUE}, mode, draws(.99, .5));
    for (const key of factorKeys) assert.ok(Number.isFinite(large[key]) && large[key] >= 1);
  }
});

test("factor summaries are medians and do not mutate the population", () => {
  const pair = [{factors: custom}, {factors: ones}];
  assert.equal(factorMedians(pair).tightenWidth, 2.5);
  assert.equal(pair[0].factors, custom);
  assert.equal(factorMedians([]), null);
  assert.equal(factorMedians([{}]), null);
});

test("inherited factors use the pre-division rectangle and do not alter the current copy", () => {
  for (const mode of ["relative","log","retention"]) {
    const settings = {mutation: {height: 1, width: 2, factorInheritance: mode, ...custom}};
    const sim = new Simulation({settings, seed: "response"});
    const parent = sim.entities[0];
    const other = sim.entities[1];
    assert.notEqual(parent.factors, other.factors);
    parent.genes = {b: -2, wE: 3};
    sim.random = draws(.1, .75, .25);
    sim.factorRandom = draws(.75, .25, .5, .99);
    const daughter = sim.divide(parent, counters());
    assert.deepEqual(daughter.genes, {b: -4, wE: 0});
    assert.deepEqual(daughter.mutation, {height: .5, width: 2});
    assert.deepEqual(parent.mutation, {height: 1, width: 2});
    assert.deepEqual(parent.factors, custom);
    assert.deepEqual(daughter.factors, inheritFactors(custom, {height: 1, width: 2},
      mode, draws(.75, .25, .5, .99)));
    assert.notDeepEqual(daughter.factors, parent.factors);
  }
});

test("seeded inheritance replay is exact and observations are detached", () => {
  for (const mode of ["relative","log","retention"]) {
    const settings = {mutation: {factorInheritance: mode}};
    const a = new Simulation({seed: "factor-replay", settings, onAttempt(event) {
      event.parentFactors.widenHeight = 99;
      if (event.childFactors) event.childFactors.tightenWidth = 99;
    }});
    const b = new Simulation({seed: "factor-replay", settings: settingsFromFile(a.settings)});
    for (let i = 0; i < 50; i++) assert.deepEqual(a.step(), b.step());
    assert.deepEqual(a.entities, b.entities);
    assert.ok(a.entities.some(e => e.factors.widenHeight !== 1.1));
    assert.deepEqual(a.populationSummary().medianFactors, factorMedians(a.entities));
  }
});
