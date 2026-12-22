"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {counters} = require("../model.cjs");
const {reproduce} = require("../../docs/simulation/mutation.mjs");

const genes = {b: -2, wE: 3};
const rectangle = {height: .55, width: 2};
const options = {widenHeight: 1.1, widenWidth: 1.1, tightenHeight: 1.1, tightenWidth: 1.1, tightening: "daughter-only", minHeight: 0, minWidth: 0};

function attempt({success, draws, starting = rectangle, settings = options, genome = genes}) {
  const stats = counters();
  const values = draws[Symbol.iterator]();
  const random = {unit() {
    const next = values.next();
    assert.equal(next.done, false, "unexpected random draw");
    return next.value;
  }};
  const result = reproduce(genome, starting, settings, success, random, stats);
  assert.equal(values.next().done, true, "unused random draw");
  return {result, stats};
}

test("a failed attempt widens exactly the selected axis without copying", () => {
  for (const [draw, axis] of [[.25, "height"], [.5, "width"]]) {
    const {result, stats} = attempt({success: false, draws: [draw]});
    assert.equal(result.axis, axis);
    assert.deepEqual(result.parentRectangle, {...rectangle, [axis]: rectangle[axis] * 1.1});
    assert.equal(result.childGenes, undefined);
    assert.equal(stats.coefficientCopies, 0);
    assert.equal(stats.heightWidenings + stats.widthWidenings, 1);
  }
  const saturated = attempt({success: false, draws: [0], starting: {height: .99, width: 2}});
  assert.deepEqual(saturated.result.parentRectangle, {height: 1, width: 2});
  assert.equal(saturated.stats.heightSaturations, 1);
});

test("successful copying uses the old rectangle before either recipient rule tightens", () => {
  for (const tightening of ["daughter-only", "shared"]) {
    const settings = {...options, tightening};
    // .52 lies between the old and new error probabilities. Each gene draws independently.
    const height = attempt({success: true, settings, draws: [.1, .52, .75, .7]});
    const pair = {height: .55 / 1.1, width: 2};
    assert.deepEqual(height.result.childRectangle, pair);
    assert.deepEqual(height.result.parentRectangle, tightening === "shared" ? pair : rectangle);
    assert.deepEqual(height.result.childGenes, {b: -4, wE: 3});
    assert.equal(height.stats.errorDraws, 1);
    assert.equal(height.stats.heightTightenings, 1);

    const width = attempt({success: true, settings, draws: [.6, .2, 0, .1, .5]});
    assert.deepEqual(width.result.childRectangle, {height: .55, width: 2 / 1.1});
    assert.deepEqual(width.result.parentRectangle, tightening === "shared" ? width.result.childRectangle : rectangle);
    assert.deepEqual(width.result.childGenes, {b: 2, wE: 3});
    assert.equal(width.stats.errorDraws, 2);
    assert.equal(width.stats.mutations, 1);
    assert.equal(width.stats.widthTightenings, 1);
  }
  assert.deepEqual(genes, {b: -2, wE: 3});
  assert.deepEqual(rectangle, {height: .55, width: 2});
});

test("zero coefficients are preserved and range limits keep rectangle values finite and positive", () => {
  const width = attempt({success: false, draws: [.9], starting: {height: .55, width: Number.MAX_VALUE}});
  assert.equal(width.result.parentRectangle.width, Number.MAX_VALUE);
  assert.equal(width.stats.mutationRangeLimits, 1);
  const height = attempt({
    success: true, draws: [0], genome: {b: 0, wE: 0},
    settings: {...options, tightenHeight: 4}, starting: {height: Number.MIN_VALUE, width: 2},
  });
  assert.equal(height.result.childRectangle.height, Number.MIN_VALUE);
  assert.deepEqual(height.result.childGenes, {b: 0, wE: 0});
  assert.equal(height.stats.mutationRangeLimits, 1);
  assert.equal(height.stats.coefficientCopies, 2);
  assert.equal(height.stats.eligibleCopies, 0);

  const copy = attempt({
    success: true, draws: [.8, .99, .75],
    genome: {b: Number.MAX_VALUE, wE: 0}, starting: {height: 1, width: 2},
  });
  assert.ok(Number.isFinite(copy.result.childGenes.b));
  assert.equal(copy.stats.copyRangeResamples, 1);
});

test("success tightens only the selected axis down to its floor for either recipient rule", () => {
  const starting = {height: .00105, width: .305};
  for (const tightening of ["daughter-only", "shared"]) {
    const settings = {...options, tightening, minHeight: .001, minWidth: .3};
    const height = attempt({success: true, draws: [.1, .001025, .75, .9], starting, settings});
    assert.deepEqual(height.result.childRectangle, {height: .001, width: .305});
    assert.deepEqual(height.result.parentRectangle, tightening === "shared" ? height.result.childRectangle : starting);
    assert.equal(height.stats.errorDraws, 1, "the current copy uses the pre-attempt height");

    const width = attempt({success: true, draws: [.6, 0, .75, .9], starting, settings});
    assert.deepEqual(width.result.childRectangle, {height: .00105, width: .3});
    assert.deepEqual(width.result.parentRectangle, tightening === "shared" ? width.result.childRectangle : starting);
    assert.equal(width.result.childGenes.b, -2 * (1 + .5 * .305), "the current copy uses the pre-attempt width");

    const failure = attempt({success: false, draws: [.6], starting: width.result.childRectangle, settings});
    assert.deepEqual(failure.result.parentRectangle, {height: .00105, width: .3 * 1.1});
  }
});
