import {Simulation, VERSION, counters} from "./simulation/model.mjs?v=8";
import {settingsFor, settingsFromFile} from "./simulation/settings.mjs?v=8";

const RATE_INTERVAL = 750;
const HISTORY_INTERVAL = 10;
const HISTORY_LIMIT = 501;
const SUCCESS_WINDOW = 100;
const RUN_FORMAT = "evo-dish-run";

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
      tick, ...values,
      biomass: values.population ? values.meanMass * values.population : 0,
      foodStock: this.sim.cells.reduce((sum, cell) => sum + cell.food, 0),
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

  save() {
    return {
      format: RUN_FORMAT, version: 1, engine: VERSION, seed: this.sim.seed,
      settings: this.initialSettings, tick: this.sim.tick, changes: this.changes,
    };
  }
}

async function makeRun(seed, settings) {
  if (typeof seed !== "string") throw new Error("The run needs a text seed.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed)));
  return new Run(seed, digest, settings);
}

async function restore(saved) {
  const preFloors = saved?.engine === "0.5.0" && saved.settings?.schemaVersion === 4;
  if (saved?.format !== RUN_FORMAT || saved.version !== 1 || (![VERSION, "0.6.0"].includes(saved.engine) && !preFloors)) {
    throw new Error("Choose a saved run from Evo Dish v0.5.0, v0.6.0 or v" + VERSION + ".");
  }
  if (!Number.isSafeInteger(saved.tick) || saved.tick < 0 || !Array.isArray(saved.changes)) {
    throw new Error("The saved tick or parameter history is invalid.");
  }

  const next = await makeRun(saved.seed, settingsFromFile(saved.settings));
  let previous = -1;
  const changes = saved.changes.map(change => {
    if (!Number.isSafeInteger(change?.tick) || change.tick <= previous || change.tick > saved.tick ||
        !change.params || Object.keys(change.params).length !== Object.keys(next.sim.settings.params).length) {
      throw new Error("The saved parameter history is invalid.");
    }
    previous = change.tick;
    return {tick: change.tick, params: settingsFor({...next.sim.settings, params: change.params}).params};
  });

  let index = 0;
  let deadline = performance.now() + 25;
  while (true) {
    if (changes[index]?.tick === next.sim.tick) next.tune(changes[index++].params);
    if (next.sim.tick === saved.tick) return next;
    if (!next.sim.entities.length) throw new Error("The saved tick is after extinction.");
    next.step();
    if (performance.now() >= deadline) {
      await new Promise(resolve => setTimeout(resolve, 0));
      deadline = performance.now() + 25;
    }
  }
}

let run;
let timer;
let running = false;
let busy = false;
let speed = 60;
let refresh = 500;
let pauseAt = 0;
let nextTick, lastFrame, rateTick, rateTime;
let frame = 0, waitingForFrame = 0;
let reason = "paused";

function publish(wait = false) {
  const {sim, totals, history, latest, peak, recentBirths, recentAttempts} = run;
  const sample = {...run.sample(), recentBirths, recentAttempts};
  let maxGeneration = null;
  for (const entity of sim.entities) maxGeneration = Math.max(maxGeneration ?? 0, entity.generation);
  lastFrame = performance.now();
  frame++;
  if (wait) waitingForFrame = frame;
  postMessage({
    type: "frame", frame, wait, running, reason, seed: sim.seed, settings: sim.settings,
    sample, cells: sim.cells, entities: sim.entities, totals, history, latest, peak, maxGeneration,
  });
}

function tickRate(now) {
  const elapsed = now - rateTime;
  if (elapsed < RATE_INTERVAL) return;
  postMessage({type: "rate", value: (run.sim.tick - rateTick) * 1000 / elapsed});
  rateTime = now;
  rateTick = run.sim.tick;
}

function stop(state = "paused") {
  clearTimeout(timer);
  timer = undefined;
  running = false;
  waitingForFrame = 0;
  reason = state;
  postMessage({type: "rate", value: 0});
}

function tick() {
  run.step();
  if (!run.sim.entities.length) stop("extinct");
  else if (run.sim.tick === pauseAt) stop("checkpoint");
}

function schedule(delay = 0) {
  if (running && !waitingForFrame && timer === undefined) timer = setTimeout(pump, delay);
}

function pump() {
  timer = undefined;
  if (!running || waitingForFrame) return;
  try {
    const period = speed ? 1000 / speed : 0;
    const deadline = performance.now() + 8;
    let advanced = false;
    while (running && performance.now() >= nextTick) {
      tick();
      advanced = true;
      const now = performance.now();
      nextTick = period ? Math.max(nextTick + period, now - 100) : now;
      if (!refresh || now >= deadline) break;
    }
    const now = performance.now();
    if (running) tickRate(now);
    if (!running || (!refresh && advanced) || (refresh && now - lastFrame >= refresh)) {
      publish(running && !refresh);
    }
    const viewDelay = refresh ? lastFrame + refresh - now : Infinity;
    schedule(Math.max(0, Math.min(nextTick - now, viewDelay)));
  } catch (error) {
    stop("error");
    postMessage({type: "error", message: error.message, running});
  }
}

async function replace(data) {
  busy = true;
  if (running) {
    stop();
    publish();
  }
  try {
    const next = data.type === "load" ? await restore(data.saved) : await makeRun(data.seed, data.settings);
    run = next;
    stop(run.sim.entities.length ? "paused" : "extinct");
    publish();
    postMessage({type: "replaced", loaded: data.type === "load", playback: data.saved?.playback});
  } finally {
    busy = false;
  }
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === "timing") {
      const speedChanged = data.speed !== speed;
      const refreshChanged = data.refresh !== refresh;
      ({speed, refresh, pauseAt} = data);
      if (running && speedChanged) nextTick = performance.now();
      if (running && refreshChanged && refresh) waitingForFrame = 0;
      if (running) {
        clearTimeout(timer);
        timer = undefined;
        schedule();
      }
      return;
    }
    if (busy) return;

    if (data.type === "new" || data.type === "load") {
      await replace(data);
      return;
    }
    if (!run) return;
    if (data.type === "reset") {
      await replace({type: "new", seed: run.sim.seed, settings: run.sim.settings});
      return;
    }

    switch (data.type) {
      case "run":
        if (running || !run.sim.entities.length || reason === "error") return;
        running = true;
        reason = "running";
        nextTick = rateTime = performance.now();
        rateTick = run.sim.tick;
        postMessage({type: "state", running, reason});
        schedule();
        break;
      case "pause":
        stop();
        publish();
        break;
      case "step":
        if (running || !run.sim.entities.length || reason === "error") return;
        try {
          tick();
        } catch (error) {
          stop("error");
          throw error;
        }
        if (reason === "checkpoint" && run.sim.tick !== pauseAt) reason = "paused";
        publish();
        break;
      case "painted":
        if (data.frame !== waitingForFrame) return;
        waitingForFrame = 0;
        schedule(Math.max(0, nextTick - performance.now()));
        break;
      case "tune":
        if (Object.entries(data.params).every(([key, value]) => run.sim.settings.params[key] === value)) break;
        run.tune(data.params);
        postMessage({type: "tuned", settings: run.sim.settings, tick: run.sim.tick});
        if (!running) publish();
        break;
      case "download-settings":
        postMessage({type: "settings", settings: run.sim.settings});
        break;
      case "save":
        if (reason === "error") throw new Error("Reset the failed simulation before saving a run.");
        postMessage({type: "saved", saved: {...run.save(), playback: {speed, refresh, pauseAt}}});
        break;
    }
  } catch (error) {
    postMessage({type: "error", message: error.message, running, reason});
  }
};
