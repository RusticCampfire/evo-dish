"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {reproductionProfile} = require("../../docs/reproduction-profile.mjs");

const entity = (b, wE, energy = 0.9895) => ({energy, genes: {b, wE}});

test("the chart includes the fee and a steep transition beyond twice mean stored energy", () => {
  const curve = reproductionProfile([entity(-80, 37), entity(-79, 37)], 2);
  assert.equal(curve.upper, 4);
  assert.ok(curve.points.find(point => point.energy === 2).mean < 0.01);
  assert.ok(curve.points.find(point => point.energy === 2.5).mean > 0.99);
  assert.equal(curve.sampled, 2);
});

test("the line is the mean of individual probabilities and the band keeps their spread", () => {
  const majority = Array.from({length: 8}, () => entity(-10, 5));
  const minority = [entity(1e6, -1e6), entity(1e6, -1e6)];
  const curve = reproductionProfile([...majority, ...minority], 2);
  const {mean, low, high} = curve.points.find(point => point.energy === 3);
  assert.ok(mean > 0.79 && mean < 0.8);
  assert.equal(low, 0);
  assert.ok(high > 0.99);
});

test("the axes scale to a changed fee and stay finite at numeric extremes", () => {
  const cost = Number.MAX_VALUE;
  const curve = reproductionProfile([entity(-cost, cost)], cost);
  assert.equal(curve.upper, cost);
  assert.ok(curve.points.every(({energy, mean}) => Number.isFinite(energy) && mean >= 0 && mean <= 1));
  assert.ok(reproductionProfile([entity(-90, 30)], 3).upper >= 6);
  assert.equal(reproductionProfile([], 2), null);
});
