import {factorKeys} from "./factors.mjs?v=10";
import defaults from "./defaults.json?v=15" with {type: "json"};

const SCHEMA_VERSION = defaults.schemaVersion;
// In inherited modes each entity carries its own four factors. The editor
// values in those modes are founder settings, never population overrides.
export function liveMutationKeys(mode) {
  const keys = ["minHeight", "minWidth"];
  return mode === "fixed" ? [...keys, ...factorKeys] : keys;
}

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
// An old pellet count only described incoming food at its former supply.
// With zero supply, use the reference supply to recover a finite density.
function upgradeParams(params) {
  // A v7 file with an omitted count used 244 pellets per tick.
  const {pelletCount = 244, ...rest} = record(params, "v7 parameters");
  if (Object.hasOwn(rest, "pelletsPerFood") || !count(pelletCount) || pelletCount < 1)
    throw new TypeError("Invalid v7 pellet count.");
  return {...rest, pelletsPerFood: pelletCount / (rest.foodSupply || defaults.params.foodSupply)};
}

// Normalize the old default at import only. Other rules cannot be replayed faithfully.
function importedMutation(mutation) {
  if (!Object.hasOwn(record(mutation, "mutation"), "tightening")) return mutation;
  const {tightening, ...values} = mutation;
  if (tightening !== "daughter-only")
    throw new Error("This file uses a retired division rule. Open it with its original simulator.");
  return values;
}

function settingsFor(input = {}) {
  record(input, "settings");
  let source = input;
  if (Object.hasOwn(input, "format")) {
    keys(input, ["format", "version", "name", "settings"], "preset");
    if (input.format !== "evo-dish-continuous-preset" || ![7, SCHEMA_VERSION].includes(input.version))
      throw new Error("Choose a continuous-space Evoset v7 or v8. Use the hex engine for older files.");
    source = record(input.settings, "preset settings");
    if (source.schemaVersion !== undefined && source.schemaVersion !== input.version)
      throw new Error("Preset and settings versions differ.");
    source = {...source, schemaVersion: input.version};
    if (!["setup","params","mutation"].every(key => Object.hasOwn(source,key)))
      throw new Error("A preset requires setup, params and mutation.");
  }
  if (source.schemaVersion === 7)
    source = {...source, schemaVersion: SCHEMA_VERSION, params: upgradeParams(source.params ?? {})};
  if (Object.hasOwn(source, "schemaVersion") && source.schemaVersion !== SCHEMA_VERSION)
    throw new Error("Unsupported settings version. Choose a continuous-space v7 or v8 file.");
  keys(source, ["schemaVersion", "setup", "params", "mutation"], "model");
  const setup = overlay(defaults.setup, source.setup === undefined ? {} : source.setup, "setup");
  const params = overlay(defaults.params, source.params === undefined ? {} : source.params, "params");
  const mutationInput = source.mutation === undefined ? {} :
    (source.schemaVersion ? importedMutation(source.mutation) : source.mutation);
  const mutation = overlay(defaults.mutation, mutationInput, "mutation");
  if (!(setup.radius > 0 && Number.isFinite(setup.radius**2) && setup.radius**2 > 0 && setup.density > 0)
    || !count(setup.founders))
    throw new RangeError("Use positive radius and density and a nonnegative whole founder count.");
  if (!(params.pelletsPerFood > 0 && Number.isFinite(1 / params.pelletsPerFood)))
    throw new RangeError("Pellets per food unit must be positive.");
  if (Math.max(setup.initialFood, params.foodSupply) * params.pelletsPerFood > 0xffffffff)
    throw new RangeError("Too many pellets for this deposit.");
  if (setup.initialMass * 0.01 <= 0 || setup.initialEnergy < 0 || setup.initialFood < 0 || setup.weightRange < 0 || setup.biasLow > setup.biasHigh) throw new RangeError("Invalid founder mass, resources or gene ranges.");
  if (Object.values(params).some(value => typeof value === "number" && value < 0) || params.energyPerFood <= 0) throw new RangeError("Physical parameters must be nonnegative and energyPerFood must be positive.");
  for (const key of ["failedAttemptFraction", "growthProbability", "growthFraction", "divisionLoss", "suddenDeath"]) if (!fraction(params[key])) throw new RangeError(key + " must lie between 0 and 1.");
  if (params.offspringShare <= 0 || params.offspringShare >= 1) throw new RangeError("offspringShare must lie strictly between 0 and 1.");
  const {height, width, minHeight, minWidth} = mutation;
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
  return {schemaVersion: SCHEMA_VERSION, setup, params, mutation};
}
// File inputs must identify their semantics explicitly. In-memory partial options
// use the current schema. Never reinterpret an unversioned historical file.
function settingsFromFile(input) {
  record(input, "settings file");
  if (!Object.hasOwn(input, "format") && ![7, SCHEMA_VERSION].includes(input.schemaVersion))
    throw new Error("Choose continuous-space settings v7 or v8. Hex files belong to the hex engine.");
  return settingsFor(input);
}
export {settingsFor, settingsFromFile, importedMutation};
