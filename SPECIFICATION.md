# Evo Dish v0.9.0

The browser and headless runners share the continuous-space model. The [v0.6.0 specification](https://github.com/RusticCampfire/evo-dish/blob/f1e5db89d75e72886d28a57d5f065f7477f5089f/SPECIFICATION.md) describes the earlier hex world.

## Geometry and food

A body of mass M at density ρ feeds within radius r = (3M / (4πρ))^(1/3), including points on the boundary. Growth and division update r immediately. No per-surface intake cap remains. A temporary index only accelerates distance queries. Entities have continuous coordinates and can overlap freely.

Food supply is measured in F per tick. The independent density P (pellets per F) can be any positive, representable number, including fractions. One full pellet contains 1/P F. Initial food and each incoming supply A generate floor(A × P) full pellets and, when needed, one smaller pellet with the residual. Zero supply creates no new income. Near-integer products within four machine epsilons of relative rounding error are treated as whole counts. A positive amount smaller than one pellet is always delivered.

Recycled mass is still spread evenly across ceil(A × P) pellets within the intersection of the original footprint and the dish, even at zero external supply. The last pellet of each deposit absorbs floating-point residue. Nothing is held back for a future tick. Old pellets retain their locations and remaining values when either parameter changes.

Food never expires. Little or no stirring can leave stock growing in unvisited regions. Large values of P increase the number of pellets and the cost of feeding and replay.

Schema 7 imports convert the old pellet count to density using the saved supply. For zero supply, the count is divided by the reference supply of 122 F. Imported v0.8.0 runs keep the saved state and use the new deposition rules from the next tick.

Every entity has a minimum viable mass of 1% of the starting founder mass. Energy capacity scales linearly with mass. Founders are independent uniform points by area. Feeding areas may overlap or extend past the wall. Only pellets inside the dish are available.

## Tick sequence

1. Remove sudden deaths and queue their body mass for recycling at the place of death.
2. Give every survivor an independent random heading and a free leap. An outward leap ends at first contact with the circular wall. A later leap can go inward. Zero leap distance disables stirring.
3. Add uniformly distributed food by area. Existing pellets keep their positions and remaining value.
4. Every hungry entity chooses one uniformly random reachable pellet per round. Lock all choices before sharing. Divide each contested pellet equally among claimants, limited by each entity’s capacity. Return unused shares to that pellet. Repeat until nobody with spare capacity has reachable food. A nonempty round fills at least one entity or exhausts at least one pellet.
5. Pay the mass-dependent persistence cost and one energy-input connection charge. Inability to pay is fatal.
6. Draw a reproduction attempt with probability sigmoid(b + wE × E). The two inherited coefficients are bias b and energy weight wE. E is raw stored energy after persistence. A division succeeds if the reproduction fee is affordable, both products meet minimum mass and both energy stores fit their new capacities. Pay the fee, set aside the configured division loss for recycling, and split remaining mass and energy by offspring share. A newborn starts at the same point as its parent. A failed attempt loses no mass and pays the failed-attempt fee.
7. Adults that did not divide successfully attempt growth with the configured probability. Gaining mass ΔM costs ΔM × foodPerMass × energyPerFood × (1 + growthSpread). A failed growth attempt pays the failed-attempt fee. A failed action pays at most its configured fraction of the full fee and at most the energy on hand.
8. Add newborns and return body mass within each footprint at death and division losses within the pre-division footprint. The recycled pellets first become available on the following tick.

## Adaptive copying

Every entity carries a mutation rectangle. Its height h is the error probability per nonzero coefficient. Its width w is the relative step half-width. On an error, a coefficient x is copied as x × (1 + (2U − 1)w), with U uniform on [0,1). Each eligible coefficient gets independent draws. A zero coefficient stays zero.

Each attempted division selects height or width with equal probability. A failure multiplies the selected dimension by k for the parent alone. Height saturates at 1. A success copies the daughter's coefficients using the parent's pre-attempt rectangle, then divides the selected dimension by k. The daughter inherits the resulting pair exactly. With daughter-only tightening the parent keeps its prior pair. With shared tightening the parent also receives the tighter pair. The parent's bias and energy weight stay as they were. Skipped attempts leave the rectangle alone.

The floors are independent. Founder values and later adjustments are bounded below by the configured minimum for each axis. The defaults are h = 0.55, w = 2, minimum h = 0.001 (0.1% copying-error probability), and minimum w = 0.3 (±30% relative step). Each combination of outcome and axis has its own factor k. The default is 1.1 for all four and the default recipient is the daughter alone. The fixed baseline also supports experimental inherited response factors under relative, retention or logarithmic variation. Zero removes the configured floor for that axis. Numerical bounds keep the pair positive and finite. The engine counts selected axes by outcome, height saturation, representational limits, coefficient error draws and actual changes. If a copy overflows, the engine resamples within the representable portion of the multiplier interval.

### Live mutation edits

An edit after tick t is visible at t and affects reproduction from t + 1. When a minimum rises, replace each living entity’s corresponding value with the larger of its current value and the new minimum. Lowering a minimum leaves the stored values unchanged. The intervention consumes no random draws and leaves genes, inherited factors and attempt counters unchanged.

The recipient rule and the four fixed response factors govern future attempts. Inherited factors remain specific to each entity. The timeline preserves the order of mutation edits within a tick, including a raise followed by a reduction while paused. Earlier ticks retain their original settings and population.

See the [engine guide](simplified-evo-dish/README.md) for reproduction traces and CLI usage.
