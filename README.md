# Evo Dish · Adaptive mutation rates

**[Run Evo Dish v0.9.1](https://rusticcampfire.github.io/evo-dish/)** · [Model](SPECIFICATION.md) · [Command line](simplified-evo-dish/README.md) · [Previous hex simulator](https://rusticcampfire.github.io/evo-dish/hex/)

Watch entities compete for food, grow and reproduce in a circular dish. Click an entity to follow it and see how its feeding area changes with mass. All simulation work runs locally in your browser.

For offline use, [download the standalone file](https://github.com/RusticCampfire/evo-dish/raw/refs/heads/main/Evo-Dish-Continuous.html) and open it in a modern browser. Press **Run** to start or **Step** to advance one tick.

Settings now use schema 8. The app also imports continuous v7 presets and v0.8.0 checkpoints. For earlier hex runs, use the [v0.6.1 simulator](https://rusticcampfire.github.io/evo-dish/hex/) and its [archived source](https://github.com/RusticCampfire/evo-dish/tree/f1e5db89d75e72886d28a57d5f065f7477f5089f). The [two-regime control](https://github.com/RusticCampfire/evo-dish/tree/37ab63c32ea35de3fc48615f3578640a631f590c) also remains available.

## Explore a run

New runs open paused with **Max** speed and a **0.5 s** display refresh. Loading a run restores the saved playback controls.

- Under **Run history**, drag the slider, enter a tick and press Enter, or focus the slider and use the arrow keys. Gold marks record changes to live parameters. The tick field is the target and the summary shows the tick currently drawn.
- The dish, selected entity, population statistics, parameter values and reproduction sigmoid all follow the viewed tick. Other charts show up to 5,000 ticks ending there.
- **Run** and **Pause** control the live simulation. It keeps advancing while you browse unless you pause it. **Step** moves one tick forward in history. At the live end it advances a paused simulation.
- **Go live**, End with the slider focused, or dragging all the way right resumes following the run. Editing and saving are available at the live end. Exploring earlier ticks leaves the trajectory intact.
- The viewer reconstructs ticks from a separate copy of the nearest checkpoint and the recorded settings changes. It spreads checkpoints farther apart as the cache fills. Saved runs omit that cache. The first seek after loading a long run can take time. New runs can be explored from tick zero. An imported v0.8.0 run starts its timeline at the actual saved tick because earlier deposits used different rules.

## Observe the dish

- Amber points are food pellets. Green dots are entity centers. Green circles show feeding areas at the current mass. Only the center has to remain inside the dish.
- Click an entity to inspect its energy, mass, ancestry and genes. Click again to cycle through overlaps. Use the arrow keys with the map focused to change the selected ID. Zoom follows the selected entity. **Fit dish** or Escape resets the view.
- Food in reach includes newly recycled material at the end of the tick. Several entities can reach the same pellet. The operator can inspect these quantities. The entities still use stored energy alone to decide whether to attempt division.
- Compare births per tick and the fraction of attempts that succeed using the history selector. Both use the last 100 ticks, or all ticks available for a younger run.
- Live edits take effect between ticks, including while paused. Geometry, founder settings, initial mutation values and the factor inheritance mode apply on **Start new run**. **Reset run** starts from the active settings and seed. **Download settings** exports the active configuration.
- Under **Playback and run files**, set a future pause tick, then **Save run**. Open the saved file with **Load run** to continue from that exact state. To compare two interventions, save once and reload that file before each branch. The checkpoint includes the current positions, all remaining pellets, inherited state, random streams, run history, recent observation window, seed and parameter changes.

## Change mutation during a run

Under **Inheritance · Live**, raising **Minimum height** or **Minimum width** immediately raises every value below that minimum. Lowering a minimum lets future successes tighten further. It leaves current values in place.

In **Fixed** mode all four **Response factors** apply live, starting with the next attempt. In inherited modes the four inputs set founder values for a new run. Existing lineages keep their own factors.

For a comparison, pause and save the run before changing a minimum. Reload that checkpoint to test each value against the same population. Saved runs with live mutation edits use run format 4 and require the updated viewer. Older files using the default division rule still load. To replay a file with an incompatible rule, use its original simulator.

## Continuous 01

The editable starting values below are provisional. The mean supply of 122 F per tick matches the total for 61 former hexes at 2 F each. Local food availability, competition and variability have changed. The new ecology still needs calibration.

| Quantity | Starting value |
|---|---:|
| Dish radius | 10 |
| Common body density | 1 |
| Passive stirring distance per survivor per tick | 0.5 |
| Food supply per tick | 122 F |
| Pellets per food unit | 10 (0.1 F per pellet) |
| Founders | 30 |
| Initial food | 0 F |

**Pellets per food unit** controls the size of new food pieces independently of supply. At 10 pellets per F, 122 F produces 1,220 pellets and 61 F produces 610. Each full pellet contains 0.1 F. One smaller pellet carries any remainder. Changing this setting leaves existing food untouched.

**Continuous-01.evoset** records the full configuration. Growth, reproduction and adaptive copying follow the v0.7.0 baseline. All four response factors are 1.1. The minimum error probability is 0.001 and the minimum relative half-width is 0.3. The parent copies before tightening the daughter’s mutation rectangle. There is no evolved locomotion or sensory input in this version.

## Source and verification

Use Node.js 22.12 or newer from this folder. No third-party packages are required. The browser worker and command-line runner use the same source in **docs/simulation**. The build script creates the standalone file from **docs**.

```sh
node build-offline.cjs
node --test simplified-evo-dish/test/*.test.cjs
node simplified-evo-dish/run.cjs --config Continuous-01.evoset --ticks 100 --seed evo-dish-01
```

See the [command-line guide](simplified-evo-dish/README.md) for seed comparisons, traces and calibration.
