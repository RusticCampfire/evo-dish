"use strict";

const {createHash, randomBytes} = require("node:crypto");
const {Simulation: ContinuousDish, VERSION, counters} = require("../docs/simulation/model.mjs");

class Simulation extends ContinuousDish {
  constructor({settings, seed = randomBytes(16).toString("hex"), onAttempt} = {}) {
    if (typeof seed !== "string" && !Number.isSafeInteger(seed)) throw new TypeError("Use a text or integer seed.");
    seed = String(seed);
    const digest = createHash("sha256").update(seed, "utf8").digest();
    super({settings, seed, digest, onAttempt});
  }
}

module.exports = {Simulation, VERSION, counters};
