const SAMPLE_LIMIT = 2048;
const CURVE_STEPS = 160;

function sortedQuantile(sorted, probability) {
  return sorted[Math.floor((sorted.length - 1) * probability)];
}

function attemptProbability({b, wE}, energy) {
  const product = wE * energy;
  const logit = Number.isFinite(product) ? b + product : (wE + b / energy) * energy;
  const odds = Math.exp(-Math.abs(logit));
  return (logit < 0 ? odds : 1) / (1 + odds);
}

function roundedCeiling(target) {
  const scale = 10 ** Math.floor(Math.log10(target));
  const multiple = [1, 2, 2.5, 4, 5, 8, 10].find(value => value >= target / scale) ?? 10;
  return Math.min(Number.MAX_VALUE, Math.max(target, multiple * scale));
}

export function reproductionProfile(entities, fee) {
  if (!entities.length) return null;
  const sampled = Math.min(entities.length, SAMPLE_LIMIT);
  const sample = sampled === entities.length ? entities : Array.from({length: sampled}, (_, index) =>
    entities[Math.floor((index + 0.5) * entities.length / sampled)]);
  const energies = sample.map(entity => entity.energy).sort((a, b) => a - b);
  const midpoints = sample.map(({genes}) => -genes.b / genes.wE)
    .filter(value => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const medianMidpoint = midpoints.length * 2 >= sampled ? sortedQuantile(midpoints, 0.5) : 0;
  const upper = roundedCeiling(Math.max(
    1,
    Math.min(Number.MAX_VALUE, 2 * fee),
    Math.min(Number.MAX_VALUE, 1.25 * sortedQuantile(energies, 0.9)),
    Math.min(Number.MAX_VALUE, 1.5 * medianMidpoint),
  ));
  const probabilities = new Float64Array(sampled);
  const points = [];
  for (let step = 0; step <= CURVE_STEPS; step++) {
    const energy = upper * (step / CURVE_STEPS);
    let sum = 0;
    for (let i = 0; i < sampled; i++) {
      const probability = attemptProbability(sample[i].genes, energy);
      sum += probability;
      probabilities[i] = probability;
    }
    probabilities.sort();
    points.push({
      energy, mean: sum / sampled,
      low: sortedQuantile(probabilities, 0.1), high: sortedQuantile(probabilities, 0.9),
    });
  }
  return {fee, upper, sampled, points};
}
