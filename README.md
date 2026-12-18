# Evo Dish

Evo Dish simulates entities feeding, growing and reproducing in a stirred hex dish. Each entity adapts its own copying-error probability and mutation step width as it attempts division.

**[Run the interactive simulator](https://rusticcampfire.github.io/petri-dish/)**

- [Executable model specification](SPECIFICATION.md)
- [Command-line engine and replay instructions](simplified-evo-dish/README.md)
- [Archived December hex control](https://github.com/RusticCampfire/petri-dish/tree/37ab63c32ea35de3fc48615f3578640a631f590c)

The browser and headless simulation share the v0.5.0 engine. From the repository root, with Node.js 22.12 or newer:

```sh
node --test simplified-evo-dish/test/*.test.cjs
node simplified-evo-dish/run.cjs --ticks 2000 --seed evo-dish-01
```
