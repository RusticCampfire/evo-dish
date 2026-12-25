import defaults from "./defaults.json?v=8" with {type: "json"};

const SCHEMA_VERSION = defaults.schemaVersion;
const PRE_FLOORS_SCHEMA_VERSION = 4;
const preFloorsMutation = {...defaults.mutation};
delete preFloorsMutation.minHeight;
delete preFloorsMutation.minWidth;

function supportedVersion(version) {
  return version === SCHEMA_VERSION || version === PRE_FLOORS_SCHEMA_VERSION;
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
  let version = SCHEMA_VERSION;
  if (Object.hasOwn(input, "format")) {
    keys(input, ["format", "version", "name", "settings"], "preset");
    if (input.format !== "simplified-evo-dish-preset" || !supportedVersion(input.version) || typeof input.name !== "string" || !input.name.trim()) {
      throw new Error("This engine requires a Simplified Evo Dish Evoset v4 or v5.");
    }
    version = input.version;
    source = record(input.settings, "preset settings");
    if (!["setup", "params", "mutation"].every(key => Object.hasOwn(source, key))) throw new Error("Preset requires setup, params and mutation.");
    if (Object.hasOwn(source, "schemaVersion") && source.schemaVersion !== version) throw new Error("Preset and settings versions must match.");
  } else if (Object.hasOwn(source, "schemaVersion")) {
    version = source.schemaVersion;
  }
  if (!supportedVersion(version)) throw new Error("Unsupported settings schema version.");
  keys(source, ["schemaVersion", "setup", "params", "mutation"], "model");
  const setup = overlay(defaults.setup, source.setup === undefined ? {} : source.setup, "setup");
  const params = overlay(defaults.params, source.params === undefined ? {} : source.params, "params");
  const mutationInput = source.mutation === undefined ? {} :
    (input.format || input.schemaVersion ? importedMutation(source.mutation) : source.mutation);
  const mutation = version === PRE_FLOORS_SCHEMA_VERSION ?
    {...overlay(preFloorsMutation, mutationInput, "mutation"), minHeight: 0, minWidth: 0} :
    overlay(defaults.mutation, mutationInput, "mutation");
  if (!count(setup.radius) || setup.radius > 30 || !count(setup.founders) || setup.founders > 1 + 3 * setup.radius * (setup.radius + 1)) throw new RangeError("Use a whole radius from 0 to 30 and at most one founder per starting hex.");
  if (setup.initialMass * 0.01 <= 0 || setup.initialEnergy < 0 || setup.initialFood < 0 || setup.weightRange < 0 || setup.biasLow > setup.biasHigh) throw new RangeError("Invalid founder mass, resources or gene ranges.");
  if (Object.values(params).some(value => typeof value === "number" && value < 0) || params.energyPerFood <= 0) throw new RangeError("Physical parameters must be nonnegative and energyPerFood must be positive.");
  for (const key of ["failedAttemptFraction", "growthProbability", "stirringProbability", "growthFraction", "divisionLoss", "suddenDeath"]) if (!fraction(params[key])) throw new RangeError(key + " must lie between 0 and 1.");
  if (params.offspringShare <= 0 || params.offspringShare >= 1) throw new RangeError("offspringShare must lie strictly between 0 and 1.");
  if (params.foodMean > 0 && params.foodSD > 0 && (params.foodMean / params.foodSD) ** 2 === 0) throw new RangeError("The food income shape is too small to represent.");
  const {height, width, minHeight, minWidth, factor} = mutation;
  if (height <= 0 || !fraction(height) || width <= 0 || factor <= 1) {
    throw new RangeError("Mutation requires 0 < height <= 1, width > 0 and factor > 1.");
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
  if (!Object.hasOwn(input, "format") && !supportedVersion(input.schemaVersion))
    throw new Error("Native settings files require schemaVersion 4 or 5.");
  return settingsFor(input);
}
export {settingsFor, settingsFromFile};
