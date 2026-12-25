import {makeRun, restore, editedSettings} from "./run.mjs?v=15";

// The live run alone owns the edit log. Each tick has one parameter snapshot
// and any ordered mutation edits. A seek never edits the live run or its RNG.
const CACHE_TARGET = 80 * 1024 * 1024;
const INITIAL_STRIDE = 64;
function estimate(run) {
  // Budget for bodies, gene/factor objects, food, recent rows and history.
  return 65536 + 480 * run.sim.entities.length + 96 * run.sim.pellets.length;
}

class Timeline {
  constructor(live, origin, budget = CACHE_TARGET) {
    this.live = live;
    this.origin = origin;
    this.first = origin.sim.tick;
    this.budget = budget;
    this.stride = INITIAL_STRIDE;
    this.cache = new Map();
    this.bytes = 0;
    this.cursor = null;
  }

  remember(run = this.live) {
    const t = run.sim.tick;
    if (t <= this.first || (t - this.first) % this.stride || this.cache.has(t)) return;
    const cost = estimate(run);
    if (cost > this.budget) return;
    // Keep the entire span addressable. Longer runs use wider checkpoint
    // spacing, not a moving cutoff that would erase their early ticks.
    while (this.bytes + cost > this.budget) {
      this.stride *= 2;
      for (const [tick, point] of this.cache) {
        if ((tick - this.first) % this.stride) {
          this.bytes -= point.cost;
          this.cache.delete(tick);
        }
      }
      if ((t - this.first) % this.stride) return;
    }
    this.cache.set(t, {cost, run: run.fork()});
    this.bytes += cost;
  }

  begin(target) {
    if (!Number.isSafeInteger(target) || target < this.first || target > this.live.sim.tick)
      throw new RangeError("Choose a tick inside this run.");
    let best = this.origin;
    for (const [tick, point] of this.cache)
      if (tick <= target && tick > best.sim.tick) best = point.run;
    if (!this.cursor || this.cursor.sim.tick > target || this.cursor.sim.tick < best.sim.tick)
      this.cursor = best.fork();
    this.target = target;
    // A tune can land on the very tick of the checkpoint, including tick 0.
    this.index = this.live.changes.findIndex(c => c.tick >= this.cursor.sim.tick);
    if (this.index === -1) this.index = this.live.changes.length;
    this.applyChanges();
  }

  applyChanges() {
    const change = this.live.changes[this.index];
    if (change?.tick === this.cursor.sim.tick) {
      this.cursor.sim.settings = {...this.cursor.sim.settings, params: change.params};
      for (const edit of change.mutationEdits ?? [])
        this.cursor.applySettings(editedSettings(this.cursor.sim.settings, {}, edit));
      this.index++;
    }
  }

  // Yield between short batches so the live clock, pause and newer seeks
  // remain responsive, even during a cold seek into a loaded run.
  advance(deadline = Infinity) {
    while (this.cursor.sim.tick < this.target) {
      this.cursor.step();
      this.applyChanges();
      this.remember(this.cursor);
      if (performance.now() >= deadline && this.cursor.sim.tick < this.target) return false;
    }
    return true;
  }
}

async function makeTimeline(run, budget) {
  let origin;
  if (run.legacyStart) {
    origin = run.legacyStart.tick === run.sim.tick ? run.fork() : await restore(run.legacyStart);
  } else {
    origin = run.sim.tick === 0 ? run.fork() : await makeRun(run.sim.seed, run.initialSettings);
  }
  const timeline = new Timeline(run, origin, budget);
  timeline.remember();
  return timeline;
}

export {makeTimeline};
