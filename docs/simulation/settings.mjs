import {factorKeys} from "./factors.mjs?v=9";
import defaults from "./defaults.json?v=9" with {type: "json"};

const SCHEMA_VERSION = defaults.schemaVersion;
function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(label + " must be an object.");
  return value;
}
function keys(value, allowed, label) {
  for (const key of Object.keys(record(value, label))) if (!allowed.includes(key)) throw new TypeError("Unknown " + label + " setting: " + key);
}
function overlay(base, changes, label) {
  keys(changes, Object.keys(base), label);
  for (const [key, value] of Object.entries(changes)) {
    if (typeof value !== typeof base[key] || (typeof value === "number" && !Number.isFinite(value))) throw new TypeError(label + "." + key + " has an invalid value.");
  }
  return {...base, ...changes};
}
function fraction(x) { return x >= 0 && x <= 1; }
function count(x) { return Number.isSafeInteger(x) && x >= 0; }
function settingsFor(input = {}) {
  record(input, "settings");
  let source = input;
  if (Object.hasOwn(input, "format")) {
    keys(input, ["format", "version", "name", "settings"], "preset");
    if (input.format !== "evo-dish-continuous-preset" || input.version !== SCHEMA_VERSION)
      throw new Error("Choose a continuous-space Evoset v7. Use the hex engine for older files.");
    source = record(input.settings, "preset settings");
    if (!["setup","params","mutation"].every(key => Object.hasOwn(source,key)))
      throw new Error("A preset requires setup, params and mutation.");
  }
  if (Object.hasOwn(source, "schemaVersion") && source.schemaVersion !== SCHEMA_VERSION)
    throw new Error("Unsupported settings version. Choose a continuous-space v7 file.");
  keys(source, ["schemaVersion", "setup", "params", "mutation"], "model");
  const setup = overlay(defaults.setup, source.setup === undefined ? {} : source.setup, "setup");
  const params = overlay(defaults.params, source.params === undefined ? {} : source.params, "params");
  const mutation = overlay(defaults.mutation, source.mutation === undefined ? {} : source.mutation, "mutation");
  if (!(setup.radius > 0 && Number.isFinite(setup.radius**2) && setup.radius**2 > 0 && setup.density > 0)
    || !count(setup.founders) || !(count(params.pelletCount) && params.pelletCount > 0))
    throw new RangeError("Use positive radius and density, a positive whole pellet count and a nonnegative whole founder count.");
  if (setup.initialMass * 0.01 <= 0 || setup.initialEnergy < 0 || setup.initialFood < 0 || setup.weightRange < 0 || setup.biasLow > setup.biasHigh) throw new RangeError("Invalid founder mass, resources or gene ranges.");
  if (Object.values(params).some(value => typeof value === "number" && value < 0) || params.energyPerFood <= 0) throw new RangeError("Physical parameters must be nonnegative and energyPerFood must be positive.");
  for (const key of ["failedAttemptFraction", "growthProbability", "growthFraction", "divisionLoss", "suddenDeath"]) if (!fraction(params[key])) throw new RangeError(key + " must lie between 0 and 1.");
  if (params.offspringShare <= 0 || params.offspringShare >= 1) throw new RangeError("offspringShare must lie strictly between 0 and 1.");
  const {height, width, minHeight, minWidth, tightening} = mutation;
  if (height <= 0 || !fraction(height) || width <= 0) {
    throw new RangeError("Mutation requires 0 < height <= 1 and width > 0.");
  }
  if (!["fixed", "relative", "log", "retention"].includes(mutation.factorInheritance)) {
    throw new RangeError('Use "fixed", "relative", "log" or "retention" for mutation.factorInheritance.');
  }
  for (const key of factorKeys) {
    if (mutation[key] < 1) throw new RangeError("mutation." + key + " must be at least 1.");
  }
  if (!fraction(minHeight) || minWidth < 0) {
    throw new RangeError("Mutation minHeight must be between 0 and 1 and minWidth must be nonnegative.");
  }
  if (tightening !== "daughter-only" && tightening !== "shared") {
    throw new RangeError('Use "daughter-only" or "shared" for mutation.tightening.');
  }
  return {schemaVersion: SCHEMA_VERSION, setup, params, mutation};
}
// File inputs must identify their semantics explicitly. In-memory partial options
// use the current schema. Never reinterpret an unversioned historical file.
function settingsFromFile(input) {
  record(input, "settings file");
  if (!Object.hasOwn(input, "format") && input.schemaVersion !== SCHEMA_VERSION)
    throw new Error("Choose continuous-space settings v7. Hex files belong to the hex engine.");
  return settingsFor(input);
}
export {settingsFor, settingsFromFile};
