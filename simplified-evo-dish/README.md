# Evo Dish command-line engine

Use Node.js 22.12 or newer. The engine has no dependencies and uses the same hex and mutation rules as [the browser simulator](https://rusticcampfire.github.io/petri-dish/).

## Run and replay

From the repository root:

```sh
node --test simplified-evo-dish/test/*.test.cjs
node simplified-evo-dish/run.cjs --ticks 2000 --seed evo-dish-01
node simplified-evo-dish/run.cjs --config evo-dish-settings.json --ticks 2000 --seed evo-dish-01
node simplified-evo-dish/evo-test.cjs --config docs/simulation/defaults.json --id 1 --ticks 35000 --seed evo-dish-01 --out adaptive-01.json
```

Download the active settings from the browser and pass the active seed and desired tick to the CLI to replay it. New settings files use schema version 5 or an Evoset v5 wrapper. Version-4 settings load with both floors disabled to reproduce the earlier behavior. The version-3 controls use the [archived engine](https://github.com/RusticCampfire/petri-dish/tree/37ab63c32ea35de3fc48615f3578640a631f590c). The CLI also accepts `--stirring` and `--growth` probability overrides.

| Mutation field | Meaning |
| --- | --- |
| `height` | Initial copying-error probability. Greater than 0 and at most 1. |
| `width` | Initial positive relative step half-width. |
| `minHeight` | Minimum copying-error probability. Defaults to 0.001. |
| `minWidth` | Minimum relative step half-width. Defaults to 0.3. |
| `factor` | Axis multiplier on failure and divisor on success. Greater than 1. |
| `tightening` | Successful recipients, either `daughter-only` or `shared`. Both use copy-first. |

`run.cjs` reports cumulative totals and pooled 500-tick windows. A window with zero attempts has a null success rate. Mutation counters report attempted rectangle adjustments by axis and outcome. Each window includes mean height and width for surviving entities.

`evo-test.cjs` saves the tick trace of births, attempts and population, the first hatch and efficiency across the final five estimated mean lifespans. A hatch requires two consecutive full 500-tick windows with at least 70% success, both ending at tick 5,000 or later. `--after-hatch` limits the follow-up within the total tick cap. The runner refuses to overwrite a result file and identifies the protocol as `adaptive-hex-v1`.

For sampled attempt records, supply `onAttempt(event)` to `new Simulation({settings, seed, onAttempt})` or to `runEvolution`. The callback receives the parent ID, tick, generation, outcome, axis and the parent's pair before and after the event. On success it also receives the daughter ID, inherited pair and pair used to copy her coefficients. For matched comparisons, record the full settings, seed list, engine commit, and stopping rule.
