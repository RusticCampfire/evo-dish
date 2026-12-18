# Evo Dish

Evo Dish simulates entities feeding, growing and reproducing in a stirred hex dish. Each entity adapts its own copying-error probability and mutation step width as it attempts division.

**[Run the interactive simulator](https://rusticcampfire.github.io/petri-dish/)**

- [Executable model specification](SPECIFICATION.md)
- [Command-line engine and replay instructions](simplified-evo-dish/README.md)
- [Archived December hex control](https://github.com/RusticCampfire/petri-dish/tree/37ab63c32ea35de3fc48615f3578640a631f590c)

## Browser controls

The Web Worker advances the simulation independently of the display. Target speed, including Max, controls how quickly it tries to advance. Display refresh controls how often the map, readings and chart update. Actual TPS counts completed ticks over elapsed time. Every tick mode waits for the display before advancing again. Set a future pause tick to stop on that tick.

Edits to environment, metabolism, growth and reproduction take effect at a tick boundary. Use **Apply all live values** to apply those fields from a loaded preset to the current run. Founder and inheritance inputs apply when starting a new run. Settings files contain model parameters. A saved run also records the seed, completed tick and live parameter changes, so opening it replays that run with this engine version. Long runs take time to replay.

## Headless engine

The browser and headless simulation share the v0.5.0 engine. From the repository root, with Node.js 22.12 or newer:

```sh
node --test simplified-evo-dish/test/*.test.cjs
node simplified-evo-dish/run.cjs --ticks 2000 --seed evo-dish-01
```
