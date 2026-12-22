# Evo Dish command-line engine

Run the following examples from the repository root with Node.js 22.12 or newer. The [browser simulator](https://rusticcampfire.github.io/petri-dish/) uses the same [model](../SPECIFICATION.md).

```sh
node --test simplified-evo-dish/test/*.test.cjs
node simplified-evo-dish/run.cjs --config Continuous-01.evoset --ticks 100 --seed evo-dish-01
```

For a local calibration panel, the following command writes one JSON record per seed and Evoset. Give each run a fresh destination filename. Repeat the --config argument with different Evosets for a matched comparison. The starting seed list is shared across configurations. Changes in events can alter subsequent random draws.

```sh
node simplified-evo-dish/calibrate.cjs --config Continuous-01.evoset --seeds 5 --ticks 25000 --out calibration.jsonl
```

The example is a proposed pilot. Each record includes survival, first hatch, births per tick, food uptake, contested claims, wall hits, remaining food and run time. Hatch uses two consecutive full 500-tick windows with at least 70% successful attempts, both ending at or after tick 5,000. A window with no attempts scores zero. The first possible hatch is tick 5,500. Only completed windows count toward hatch. The calibration runner stops extinct populations and reports the observed lifetime. Its per-tick rates use the completed ticks. Compare survival separately.

The test suite checks the spatial index against direct distance calculations, food balance, both causes of death, shared feeding, wall contact, coincident births, adaptive copying, deterministic continuation and parity between the offline worker and the headless engine. Use the same engine and JavaScript runtime when exact numerical replay matters.

## Reports and replay

Use `run.cjs` for a summary, totals and 500-tick windows. Pass `--out FILE` to write the report. The optional overrides are `--leap L` for passive displacement and `--growth P` for growth probability. For exact continuation from a browser checkpoint with changes during a run, use **Load run** in the browser.

For per-tick birth, attempt and population counts, use the trace runner with a new output file.

```sh
node simplified-evo-dish/evo-test.cjs --config Continuous-01.evoset --id 1 --ticks 25000 --seed evo-dish-01 --out trace-01.json
```

[Previous hex engine and CLI](https://github.com/RusticCampfire/petri-dish/tree/f1e5db89d75e72886d28a57d5f065f7477f5089f/simplified-evo-dish)
