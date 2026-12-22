function pickAxis(random) {
  return random.unit() < 0.5 ? "height" : "width";
}

function adjust(rectangle, axis, settings, success, stats, factors) {
  const value = rectangle[axis];
  const {minHeight, minWidth} = settings;
  const factor = success
    ? (axis === "height" ? factors.tightenHeight : factors.tightenWidth)
    : (axis === "height" ? factors.widenHeight : factors.widenWidth);
  if (factor === 1) return {...rectangle};
  const next = success ? value / factor : value * factor;
  const ceiling = axis === "height" ? 1 : Number.MAX_VALUE;
  const floor = axis === "height" ? minHeight : minWidth;
  if (!success && axis === "height" && next >= 1) stats.heightSaturations++;
  if (next === 0 || (next === value && (success || value !== ceiling)) ||
      (axis === "width" && !Number.isFinite(next))) stats.mutationRangeLimits++;
  return {...rectangle, [axis]: Math.max(Number.MIN_VALUE, floor, Math.min(ceiling, next))};
}

function displace(value, width, random, stats) {
  const updated = value * (1 + (2 * random.unit() - 1) * width);
  if (Number.isFinite(updated)) return updated;
  // Resample from the representable portion of the multiplier interval.
  stats.copyRangeResamples++;
  const bound = Number.MAX_VALUE / Math.abs(value);
  const low = Math.max(1 - width, -bound);
  const high = Math.min(1 + width, bound);
  const u = random.unit();
  const finite = value * ((1 - u) * low + u * high);
  return Number.isFinite(finite) ? finite : Math.sign(finite) * Number.MAX_VALUE;
}

function copyGenome(genes, {height, width}, random, stats) {
  const copy = {...genes};
  for (const [name, value] of Object.entries(genes)) {
    stats.coefficientCopies++;
    if (value === 0) continue;
    stats.eligibleCopies++;
    if (height === 1 || random.unit() < height) {
      copy[name] = displace(value, width, random, stats);
      stats.errorDraws++;
      if (copy[name] !== value) stats.mutations++;
    }
  }
  return copy;
}

export function reproduce(genes, rectangle, settings, success, random, stats, factors = settings) {
  const axis = pickAxis(random);
  const adjusted = adjust(rectangle, axis, settings, success, stats, factors);
  const parentRectangle = !success || settings.tightening === "shared" ? adjusted : rectangle;
  if (!success) {
    stats[axis === "height" ? "heightWidenings" : "widthWidenings"]++;
    return {axis, parentRectangle};
  }

  stats[axis === "height" ? "heightTightenings" : "widthTightenings"]++;
  const childGenes = copyGenome(genes, rectangle, random, stats);
  return {axis, parentRectangle, childRectangle: adjusted, childGenes};
}
