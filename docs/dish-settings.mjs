import {factorKeys} from "./simulation/factors.mjs?v=10";
import {settingsFor, settingsFromFile, liveMutationKeys} from "./simulation/settings.mjs?v=14";

const STORAGE_KEY = "evo-dish.continuous-presets.v1";
const GROUPS = [
  ["Dish geometry", "setup", [
    ["radius", "Dish radius", "length", 0],
    ["density", "Body density", "mass / volume", 0],
  ]],
  ["Environment", "params", [
    ["foodSupply", "Food supply", "F / tick", 0],
    ["pelletsPerFood", "Pellets", "per food unit (F)", 0],
    ["leap", "Stirring distance", "per tick", 0],
    ["suddenDeath", "Sudden death probability", "per tick", 0, 1],
  ]],
  ["Metabolism", "params", [
    ["energyPerFood", "Energy per food", "E/F", 0],
    ["foodPerMass", "Food per mass", "F/M", 0],
    ["energyCapacity", "Energy capacity", "E/M", 0],
    ["persistence", "Persistence cost", "E/M/tick", 0],
    ["connectionCost", "Connection maintenance", "E/tick", 0],
    ["failedAttemptFraction", "Failed-attempt fee fraction", "", 0, 1],
  ]],
  ["Growth and reproduction", "params", [
    ["growthProbability", "Growth probability", "per eligible tick", 0, 1],
    ["growthFraction", "Mass growth fraction", "", 0, 1],
    ["growthSpread", "Growth energy surcharge", "fraction", 0],
    ["reproductionCost", "Reproduction cost", "E", 0],
    ["divisionLoss", "Division mass loss", "fraction", 0, 1],
    ["offspringShare", "Daughter share", "fraction", 0, 1],
  ]],
  ["Founders and initial setup", "setup", [
    ["founders", "Founders", "", 0, undefined, 1],
    ["initialMass", "Founder mass", "M", 0],
    ["initialEnergy", "Founder energy", "E", 0],
    ["initialFood", "Starting food", "F total", 0],
    ["biasLow", "Bias lower bound"],
    ["biasHigh", "Bias upper bound"],
    ["weightRange", "Founder energy weight range", "±", 0],
  ]],
  ["Initial mutation", "mutation", [
    ["height", "Initial error chance", "", 0, 1],
    ["width", "Initial step half-width", "", 0],
  ]],
  ["Inheritance", "mutation", [
    ["minHeight", "Minimum height", "error probability", 0, 1],
    ["minWidth", "Minimum width", "relative step half-width", 0],
  ]],
];

const byId = id => document.getElementById(id);
const defaults = settingsFor();
let activeMode = defaults.mutation.factorInheritance;
const presets = byId("preset");
const remove = byId("remove-preset");
const seed = byId("seed");
const dialog = byId("preset-dialog");
const notes = byId("settings-note");
const fields = Object.fromEntries(["setup", "params", "mutation"].map(key => [key, new Map()]));
const saved = new Map();
const liveTimers = new Map();

function cancelEdit(input) {
  clearTimeout(liveTimers.get(input));
  liveTimers.delete(input);
}

function cancelScheduled() {
  for (const timer of liveTimers.values()) clearTimeout(timer);
  liveTimers.clear();
}

function note(message, error = false) {
  notes.textContent = message;
  notes.classList.toggle("error", error);
}

function factorsAreLive() {
  return activeMode === "fixed" && byId("factorInheritance").value === "fixed";
}

function explainFactors() {
  const mode = byId("factorInheritance").value;
  const live = factorsAreLive();
  byId("factor-scope").textContent = live ? " · Live" : " · Next run";
  byId("factor-table").setAttribute("aria-label", live ? "Live response factors" : "Initial response factors");
  const notes = {
    fixed: "Failure multiplies one axis. Success divides one axis. Set a factor to 1 to disable that response.",
    relative: "Daughters inherit four factors. Copying errors change each factor’s distance from 1 by a relative step. A starting value of 1 stays fixed.",
    retention: "Daughters inherit four factors. Copying errors vary the reciprocal of each factor within the valid interval from 0 to 1. A starting value of 1 stays fixed.",
    log: "Daughters inherit four factors. Opposite steps multiply or divide the distance from 1 by the same amount. A starting value of 1 stays fixed.",
  };
  byId("factor-note").textContent = (mode !== activeMode ? "Mode and factors apply on the next run. " : "") + notes[mode];
}

function mountGroups(onLiveEdit) {
  for (const key of ["factorInheritance", ...factorKeys]) {
    const input = byId(key);
    input.name = "mutation." + key;
    fields.mutation.set(key, input);
  }
  byId("factorInheritance").addEventListener("change", () => {
    for (const key of factorKeys) cancelEdit(byId(key));
    explainFactors();
  });
  const groups = byId("parameter-groups");
  for (const [title, section, definitions] of GROUPS) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = title;
    const inheritance = section === "mutation" && definitions.every(([key]) => liveMutationKeys().includes(key));
    if (section === "params" || inheritance) {
      const scope = document.createElement("span");
      scope.className = "version";
      scope.textContent = " · Live";
      summary.append(scope);
    }
    const container = document.createElement("div");
    container.className = "parameter-fields";
    for (const [key, label, unit, min, max, step = "any"] of definitions) {
      const row = document.createElement("label");
      row.textContent = label;
      if (unit) {
        const small = document.createElement("small");
        small.textContent = unit;
        row.append(small);
      }
      const input = document.createElement("input");
      input.type = "number";
      input.id = key;
      input.name = section + "." + key;
      input.required = true;
      input.step = step;
      if (min !== undefined) input.min = min;
      if (max !== undefined) input.max = max;
      row.append(input);
      container.append(row);
      fields[section].set(key, input);
      if (key === "pelletsPerFood") input.setAttribute("aria-label", "Pellets per food unit");
    }
    if (inheritance) {
      const row = document.createElement("label");
      row.className = "tightening-rule";
      row.textContent = "Tighten after success";
      const select = document.createElement("select");
      select.id = "tightening";
      select.name = "mutation.tightening";
      select.add(new Option("Daughter only", "daughter-only"));
      select.add(new Option("Parent and daughter", "shared"));
      fields.mutation.set("tightening", select);
      row.append(select);
      container.append(row);
      const help = document.createElement("p");
      help.className = "form-note";
      help.textContent = "Raising a minimum lifts lower values immediately. Lowering it allows future tightening.";
      container.append(help);
    }
    details.append(summary, container);
    if (title === "Environment" || title === "Dish geometry") details.open = true;
    groups.insertBefore(details, byId("factor-editor"));
  }
  function liveSection(input) {
    if (fields.params.get(input.id) === input) return "params";
    if (fields.mutation.get(input.id) === input && liveKeys().includes(input.id)) return "mutation";
  }
  function commit(input) {
    cancelEdit(input);
    const section = liveSection(input);
    if (!section) return;
    try {
      onLiveEdit({[section]: {[input.id]: readField(input)}});
    } catch (error) {
      note(error.message, true);
    }
  }

  groups.addEventListener("input", ({target}) => {
    selectPreset("");
    if (!liveSection(target)) return;
    cancelEdit(target);
    if (target.validity.valid) liveTimers.set(target, setTimeout(() => commit(target), 350));
  });
  groups.addEventListener("change", ({target}) => {
    if (liveSection(target)) commit(target);
  });
  groups.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.type === "number" && liveSection(event.target)) {
      event.preventDefault();
      commit(event.target);
    }
  });
}

function selectPreset(value) {
  presets.value = value;
  remove.hidden = !value.startsWith("saved:");
}

function writeFields(settings) {
  cancelScheduled();
  for (const [section, entries] of Object.entries(fields)) {
    for (const [key, input] of entries) input.value = settings[section][key];
  }
  explainFactors();
}

function readField(input) {
  if (input.id === "pelletsPerFood" && !(input.valueAsNumber > 0))
    throw new Error("Pellets per food unit must be positive.");
  if (!input.validity.valid) {
    input.closest("details").open = true;
    input.reportValidity();
    throw new Error("Check the value for " + (input.getAttribute("aria-label") ?? input.labels[0].firstChild.textContent).toLowerCase() + ".");
  }
  return input.type === "number" ? input.valueAsNumber : input.value;
}

function readSection(section) {
  return Object.fromEntries(Array.from(fields[section], ([key, input]) => [key, readField(input)]));
}

function readSettings() {
  return settingsFor({setup: readSection("setup"), params: readSection("params"), mutation: readSection("mutation")});
}

function liveKeys() {
  return liveMutationKeys(factorsAreLive() ? "fixed" : undefined);
}

function readLiveSettings() {
  const mutation = Object.fromEntries(liveKeys().map(key => [key, readField(fields.mutation.get(key))]));
  return {params: readSection("params"), mutation};
}

function refreshPresetOptions() {
  presets.querySelector("optgroup")?.remove();
  if (!saved.size) return;
  const group = document.createElement("optgroup");
  group.label = "Saved in this browser";
  for (const name of saved.keys()) group.append(new Option(name, "saved:" + name));
  presets.append(group);
}

function persist(values) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(values)));
  saved.clear();
  for (const [key, value] of values) saved.set(key, value);
  refreshPresetOptions();
}

function mountPresets() {
  try {
    const cache = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    for (const [name, settings] of cache) {
      if (typeof name === "string") saved.set(name, settingsFromFile(settings));
    }
  } catch {
    note("The saved presets could not be read. You can still load and download settings files.", true);
  }
  refreshPresetOptions();
  presets.addEventListener("change", () => {
    const key = presets.value;
    selectPreset(key);
    if (!key) return;
    if (key === "default") writeFields(defaults);
    else if (key === "still") writeFields(settingsFor({params: {leap: 0}}));
    else writeFields(saved.get(key.slice(6)));
    note("Preset loaded. Apply all live values or start a new run.");
  });
  const input = byId("settings-file");
  byId("import-settings").addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      writeFields(settingsFromFile(JSON.parse(await file.text())));
      selectPreset("");
      note("Settings loaded. Apply all live values or start a new run.");
    } catch (error) {
      note(error.message, true);
    }
  });

  byId("save-preset").addEventListener("click", () => {
    try {
      readSettings();
      byId("preset-form").reset();
      byId("preset-error").textContent = "";
      dialog.showModal();
    } catch (error) {
      note(error.message, true);
    }
  });
  byId("cancel-preset").addEventListener("click", () => dialog.close());
  byId("preset-form").addEventListener("submit", event => {
    event.preventDefault();
    try {
      const name = byId("preset-name").value.trim();
      if (!name || saved.has(name)) throw new Error("Enter a new preset name.");
      const next = new Map(saved);
      next.set(name, readSettings());
      persist(next);
      selectPreset("saved:" + name);
      dialog.close();
      note("Preset saved in this browser.");
    } catch (error) {
      byId("preset-error").textContent = error.message;
    }
  });
  remove.addEventListener("click", () => {
    const name = presets.value.slice(6);
    if (!saved.has(name) || !confirm("Delete the preset “" + name + "” from this browser?")) return;
    try {
      const next = new Map(saved);
      next.delete(name);
      persist(next);
      selectPreset("");
      note("Preset deleted from this browser.");
    } catch (error) {
      note(error.message, true);
    }
  });
}

export function mountEditor(onLiveEdit) {
  mountGroups(onLiveEdit);
  writeFields(defaults);
  mountPresets();
  let draft;
  const box = byId("editor-fields");
  return {
    preview(frame) {
      // Preserve uncommitted setup, preset and seed fields verbatim while
      // showing the exact settings that were active at the selected tick.
      if (frame) {
        if (!draft) {
          cancelScheduled();
          draft = Array.from(box.querySelectorAll("input:not([type=file]),select"), el => [el, el.value]);
          box.disabled = true;
          byId("review-note").hidden = false;
          notes.hidden = true;
        }
        writeFields(frame.settings);
        seed.value = frame.seed;
        presets.value = "";
      } else if (draft) {
        for (const [el, value] of draft) el.value = value;
        draft = null;
        box.disabled = false;
        byId("review-note").hidden = true;
        notes.hidden = false;
        explainFactors();
      }
    },
    note, readSettings, readLiveSettings, cancelScheduled,
    setActiveMode(mode) {
      activeMode = mode;
      explainFactors();
    },
    readSeed() {
      if (!seed.reportValidity()) throw new Error("Enter a seed for the new run.");
      return seed.value;
    },
    showLoaded(settings, text) {
      writeFields(settings);
      seed.value = text;
      selectPreset("");
    },
  };
}
