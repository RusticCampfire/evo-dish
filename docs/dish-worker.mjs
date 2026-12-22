import {packPellets} from "./dish-pellets.mjs?v=11";
import {makeTimeline} from "./timeline.mjs?v=10";
import {makeRun, restore} from "./run.mjs?v=10";
const RATE_INTERVAL = 750;
let run;
let timer;
let running = false;
let busy = false;
let speed = 0;
let refresh = 500;
let pauseAt = 0;
let nextTick, lastFrame, rateTick, rateTime;
let frame = 0, waitingForFrame = 0, displayInFlight = 0;
let reason = "paused";

let timeline, seekTimer;

function view(source) {
  const {sim, totals, history, latest, peak, recentBirths, recentAttempts} = source;
  const sample = {...source.sample(), recentBirths, recentAttempts};
  let maxGeneration = null;
  for (const entity of sim.entities) maxGeneration = Math.max(maxGeneration ?? 0, entity.generation);
  return {
    seed: sim.seed, settings: sim.settings, sample, pellets: packPellets(sim.pellets),
    entities: sim.entities, totals, history, latest, peak, maxGeneration,
  };
}

function postView(source, header) {
  const snapshot = view(source);
  postMessage({...header, ...snapshot}, [snapshot.pellets.buffer]);
}

function publish(wait = false) {
  // At a timed refresh, keep at most one live display update in flight.
  // Never block the simulation on it. Pause and checkpoint frames bypass
  // this gate. Explicit "Every tick" mode still waits for each paint.
  if (running && !wait && displayInFlight) return;
  lastFrame = performance.now();
  frame++;
  if (wait) waitingForFrame = frame;
  else if (running) displayInFlight = frame;
  postView(run, {type: "frame", frame, wait, running, reason, first: timeline.first});
}

function cancelSeek() {
  clearTimeout(seekTimer);
  seekTimer = undefined;
}

function seek({id, tick, preview}) {
  cancelSeek();
  let start = true;
  let previous = performance.now();
  function batch() {
    try {
      if (start) {
        timeline.begin(tick);
        start = false;
      }
      if (timeline.advance(performance.now() + 8)) {
        postView(timeline.cursor, {type: "past", id});
        return;
      }
      // During a drag, show a real intermediate frame and label it with
      // its actual tick. The exact target follows unless superseded.
      if (preview && tick - timeline.cursor.sim.tick <= timeline.stride) {
        postView(timeline.cursor, {type: "past", id});
        preview = false;
      }
      if (performance.now() - previous > 350) {
        postMessage({type: "seeking", id, tick: timeline.cursor.sim.tick});
        previous = performance.now();
      }
      seekTimer = setTimeout(batch, 0);
    } catch (error) {
      postMessage({type: "seek-error", id, message: error.message});
    }
  }
  batch();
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
  waitingForFrame = displayInFlight = 0;
  reason = state;
  postMessage({type: "rate", value: 0});
}

function tick() {
  run.step();
  timeline.remember();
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
    const viewDelay = refresh && !displayInFlight ? lastFrame + refresh - now : Infinity;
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
    const nextTimeline = await makeTimeline(next);
    cancelSeek();
    timeline = nextTimeline;
    run = next;
    stop(run.sim.entities.length ? "paused" : "extinct");
    publish();
    postMessage({type: "replaced", loaded: data.type === "load", changeTicks: run.changes.map(c => c.tick), playback: data.saved?.playback});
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
      if (running && refreshChanged) waitingForFrame = displayInFlight = 0;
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
      case "seek":
        seek(data);
        break;
      case "live":
        cancelSeek();
        timeline.cursor = null;
        if (running && refresh) publish();
        break;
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
        if (data.frame === displayInFlight) {
          displayInFlight = 0;
          // If the display fell behind, send only the most recent state.
          if (running && refresh && performance.now() - lastFrame >= refresh) publish();
          break;
        }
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
