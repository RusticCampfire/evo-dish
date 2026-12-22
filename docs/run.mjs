import {initialFactors} from "./simulation/factors.mjs?v=10";
import {Simulation, VERSION, counters} from "./simulation/model.mjs?v=12";
import {settingsFor, settingsFromFile} from "./simulation/settings.mjs?v=12";


const HISTORY_INTERVAL = 10;
const HISTORY_LIMIT = 501;
const SUCCESS_WINDOW = 100;
const RUN_FORMAT = "evo-dish-continuous-run";

class Run {
  constructor(seed, digest, settings) {
    this.sim = new Simulation({seed, digest, settings});
    this.initialSettings = structuredClone(this.sim.settings);
    this.changes = [];
    this.totals = counters();
    this.keys = Object.keys(this.totals);
    this.recent = [];
    this.recentBirths = this.recentAttempts = 0;
    this.latest = null;
    this.peak = this.sim.entities.length;
    this.history = [this.sample()];
  }

  sample() {
    const {tick} = this.sim;
    const values = this.sim.populationSummary();
    return {
      tick, ...values, ...(values.medianFactors ?? initialFactors(this.sim.settings.mutation)),
      biomass: values.population ? values.meanMass * values.population : 0,
      foodStock: this.sim.foodStock, pelletCount: this.sim.pellets.length,
      birthsPerTick:this.recentBirths/Math.max(1,this.recent.length),
      efficiency: this.recentAttempts ? this.recentBirths / this.recentAttempts : null,
    };
  }

  step() {
    const row = this.sim.step();
    this.latest = row;
    this.peak = Math.max(row.population, this.peak);
    for (const key of this.keys) this.totals[key] += row[key];
    this.recentBirths += row.births;
    this.recentAttempts += row.reproductionAttempts;
    this.recent.push(row);
    if (this.recent.length > SUCCESS_WINDOW) {
      const oldest = this.recent.shift();
      this.recentBirths -= oldest.births;
      this.recentAttempts -= oldest.reproductionAttempts;
    }
    if (row.tick % HISTORY_INTERVAL === 0) {
      this.history.push(this.sample());
      if (this.history.length > HISTORY_LIMIT) this.history.shift();
    }
  }

  tune(params) {
    this.sim.settings = settingsFor({...this.sim.settings, params: {...this.sim.settings.params, ...params}});
    const change = {tick: this.sim.tick, params: this.sim.settings.params};
    if (this.changes.at(-1)?.tick === change.tick) this.changes[this.changes.length - 1] = change;
    else this.changes.push(change);
  }

  // Historical views have their own mutable state. Rows and samples are
  // append-only, so checkpoints can share their contents safely.
  fork() {
    return Object.assign(Object.create(Run.prototype), this, {
      sim: this.sim.fork(), totals: {...this.totals}, changes: [],
      recent: this.recent.slice(), history: this.history.slice(), legacyStart: undefined,
    });
  }

  save() {
    return structuredClone({
      format: RUN_FORMAT, version: 3, engine: VERSION, seed: this.sim.seed,
      initialSettings: this.initialSettings, tick: this.sim.tick, changes: this.changes,
      state: this.sim.checkpoint(), totals:this.totals, recent:this.recent,
      peak:this.peak, history:this.history,
      ...(this.legacyStart ? {legacyStart: this.legacyStart} : {}),
    });
  }
}

async function makeRun(seed, settings) {
  if (typeof seed !== "string") throw new Error("The run needs a text seed.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed)));
  return new Run(seed, digest, settings);
}

async function restore(saved) {
  const legacy = saved?.version === 2 && saved.engine === "0.8.0";
  if (saved?.format !== RUN_FORMAT || (!legacy && (saved.version !== 3 || saved.engine !== VERSION)) ||
      saved.state?.engine !== saved.engine || saved.state.tick !== saved.tick || !Array.isArray(saved.changes) ||
      saved.initialSettings?.schemaVersion !== (legacy ? 7 : 8) ||
      saved.state.settings?.schemaVersion !== saved.initialSettings.schemaVersion)
    throw new Error("Choose a continuous-space run from v0.8.0 or v" + VERSION + ".");
  const initial = settingsFromFile(saved.initialSettings);
  const next = await makeRun(saved.seed, initial);
  next.sim.restore({...saved.state, engine: VERSION});
  // v0.8 used different fractional deposits. Keep that actual boundary
  // once, including on re-save, instead of re-simulating it with v0.9 rules.
  if (legacy) {
    if (saved.legacyStart) throw new Error("Unexpected nested checkpoint.");
    next.legacyStart = saved;
  } else if (saved.legacyStart) {
    const base = saved.legacyStart;
    if (base.version !== 2 || base.engine !== "0.8.0" || base.seed !== saved.seed ||
        !Number.isSafeInteger(base.tick) || base.tick < 0 || base.tick > saved.tick)
      throw new Error("Invalid starting checkpoint.");
    next.legacyStart = base;
  }
  let previous = -1;
  for (const change of saved.changes) {
    if (!Number.isSafeInteger(change?.tick) || change.tick <= previous || change.tick > saved.tick ||
        !change.params || Object.keys(change.params).length !== Object.keys(initial.params).length)
      throw new Error("Invalid parameter history.");
    const params = settingsFor({...saved.initialSettings,params:change.params}).params;
    next.changes.push({tick:change.tick,params});
    previous = change.tick;
  }
  const expected = {...initial,params:next.changes.at(-1)?.params ?? initial.params};
  const validCounts = row => next.keys.every(k=>Number.isFinite(row?.[k]) && row[k]>=0);
  if (JSON.stringify(expected)!==JSON.stringify(next.sim.settings) ||
      !validCounts(saved.totals) || !Array.isArray(saved.recent) ||
      saved.recent.length!==Math.min(SUCCESS_WINDOW,saved.tick) ||
      !saved.recent.every((a,i)=>validCounts(a) && a.tick===saved.tick-saved.recent.length+i+1) ||
      !Number.isSafeInteger(saved.peak) || saved.peak<next.sim.entities.length ||
      !Array.isArray(saved.history) || !saved.history.length || saved.history.length>HISTORY_LIMIT ||
      !saved.history.every((a,i)=>a?.tick===(Math.floor(saved.tick/HISTORY_INTERVAL)+1-saved.history.length+i)*HISTORY_INTERVAL))
    throw new Error("Invalid checkpoint history or settings.");
  for (const k of ["totals","recent","peak","history"]) next[k]=structuredClone(saved[k]);
  next.latest=next.recent.at(-1) ?? null;
  next.recentBirths=next.recent.reduce((n,a)=>n+a.births,0);
  next.recentAttempts=next.recent.reduce((n,a)=>n+a.reproductionAttempts,0);
  return next;
}
export {Run, makeRun, restore};
