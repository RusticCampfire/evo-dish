// Each factor is 1 + a nonnegative response strength. The four strengths
// have no target values or ratios. Only a parent's own rectangle is needed.
export const factorKeys = ["widenHeight", "widenWidth", "tightenHeight", "tightenWidth"];

export function initialFactors(settings) {
  return Object.fromEntries(factorKeys.map(key => [key, settings[key]]));
}

export function inheritFactors(parent, {height, width}, mode, random) {
  const child = {...parent};
  for (const key of factorKeys) {
    const strength = parent[key] - 1;
    if (strength === 0 || (height < 1 && random.unit() >= height)) continue;
    if (mode === "retention") {
      // The reciprocal of the factor is the fraction kept when dividing.
      // Draw uniformly from the valid part of its relative mutation interval.
      const low = Math.max(0, 1 - width) / parent[key];
      const high = Math.min(1, (1 + width) / parent[key]);
      const retained = low + (high - low) * (1 - random.unit());
      child[key] = Math.min(Number.MAX_VALUE, Math.max(1 + Number.EPSILON, 1 / retained));
      continue;
    }
    const u = 2 * random.unit() - 1;
    // Both kernels have the same maximum increase. Relative changes reflect
    // negative strengths. Log changes give reciprocal multipliers for ±u.
    const multiplier = mode === "relative" ? Math.abs(1 + u * width) : Math.exp(u * Math.log1p(width));
    // Keep an enabled response representable. Exactly 1 is reserved for an
    // intentionally disabled response in the starting configuration.
    child[key] = Math.min(Number.MAX_VALUE, Math.max(1 + Number.EPSILON, 1 + strength * multiplier));
  }
  return child;
}

export function factorMedians(entities) {
  if (!entities.length || !entities[0].factors) return null;
  const mid = Math.floor(entities.length / 2);
  return Object.fromEntries(factorKeys.map(key => {
    const ordered = entities.map(e => e.factors[key]).sort((a, b) => a - b);
    const median = ordered.length % 2 ? ordered[mid] : ordered[mid-1] + (ordered[mid] - ordered[mid-1]) / 2;
    return [key, median];
  }));
}
