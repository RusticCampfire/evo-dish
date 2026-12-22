"use strict";

const {parseArgs} = require("node:util");
const {readFile, writeFile, mkdtemp, rename, rm} = require("node:fs/promises");
const {dirname, join} = require("node:path");
const {Simulation, VERSION, counters} = require("./model.cjs");
const {settingsFor, settingsFromFile} = require("./settings.cjs");

const WINDOW = 500;
const usage = [
  "node run.cjs --ticks N [--config FILE] [--growth P] [--leap L] [--seed TEXT] [--out FILE]",
  "",
  "  --ticks    Whole number of ticks to advance, including zero.",
  "  --config   Continuous Evo Dish settings JSON or Evoset (v8 or v7).",
  "  --growth   Probability of growth for an eligible adult, between 0 and 1.",
  "  --leap     Passive stirring distance per tick, zero or greater.",
  "  --seed     Text seed for replay. A fresh seed is generated when omitted.",
  "  --out      Write the JSON report to this file. By default JSON goes to stdout.",
].join("\n");

function measured(counts) {
  const reproductionEfficiency = counts.reproductionAttempts ? counts.births / counts.reproductionAttempts : null;
  return {...counts, reproductionEfficiency};
}

function runReport({settings, seed, ticks}) {
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw new RangeError("Ticks must be a nonnegative whole number.");
  const dish = new Simulation({settings, seed});
  const total = counters();
  const keys = Object.keys(total);
  let window = counters();
  let fromTick = 1;
  let extinctionTick = dish.entities.length ? null : 0;
  const windows = [];
  for (let i = 0; i < ticks && dish.entities.length; i++) {
    const result = dish.step();
    for (const key of keys) {
      total[key] += result[key];
      window[key] += result[key];
    }
    if (extinctionTick === null && result.population === 0) extinctionTick = result.tick;
    if (result.tick % WINDOW === 0 || result.tick === ticks || !result.population) {
      windows.push({fromTick, toTick: result.tick, ...measured(window), foodStock: dish.foodStock, pellets: dish.pellets.length, ...dish.populationSummary()});
      window = counters();
      fromTick = result.tick + 1;
    }
  }
  return {
    model: "Continuous Evo Dish", version: VERSION, seed: dish.seed, settings: dish.settings,
    ticks: dish.tick, requestedTicks: ticks, extinctionTick, windowTicks: WINDOW, totals: measured(total), final: dish.populationSummary(), windows,
  };
}

async function writeReport(path, text) {
  const staging = await mkdtemp(join(dirname(path), ".evo-dish-"));
  try {
    const temporary = join(staging, "report.json");
    await writeFile(temporary, text, "utf8");
    await rename(temporary, path);
  } finally {
    await rm(staging, {recursive: true, force: true});
  }
}

async function main() {
  const {values} = parseArgs({options: {
    ticks: {type: "string"}, config: {type: "string"}, seed: {type: "string"},
    growth: {type: "string"}, leap: {type: "string"}, out: {type: "string"},
    help: {type: "boolean", short: "h"},
  }});
  if (values.help) return console.log(usage);
  if (!/^\d+$/.test(values.ticks ?? "")) throw new Error("Supply --ticks N. See --help for usage.");
  const settings = values.config ? settingsFromFile(JSON.parse(await readFile(values.config, "utf8"))) : settingsFor();
  for (const key of ["growth", "leap"]) {
    if (values[key] === undefined) continue;
    if (!values[key].trim()) throw new Error("--" + key + " needs a number.");
    settings.params[key === "growth" ? "growthProbability" : "leap"] = Number(values[key]);
  }
  const report = runReport({settings, seed: values.seed, ticks: Number(values.ticks)});
  const json = JSON.stringify(report, null, 2) + "\n";
  if (values.out === undefined) {
    process.stdout.write(json);
    return;
  }
  await writeReport(values.out, json);
  console.log("Tick " + report.ticks + " | population " + report.final.population + " | " + values.out);
}

if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = {runReport};
