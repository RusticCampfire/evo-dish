# Evo Dish v0.6.0

Evo Dish is a hex-grid model of reproduction and adaptive copying. The browser and Node runners use the same engine.

## Space and resources

A finite hex grid of radius R has 1 + 3R(R + 1) cells. Multiple entities can share a cell. An entity of mass M has surface 2√(πM), energy capacity proportional to M, and a minimum viable mass of 1% of founder mass.

Food income is independent across cells and ticks. It is gamma-distributed by the configured mean and standard deviation. A mean of zero supplies no food and a standard deviation of zero supplies a constant amount. Food accumulates. Entities sharing a hex feed simultaneously. Each demand is limited by surface and energy headroom. Scarce food is divided in proportion to surface subject to each entity's demand.

## Tick sequence

1. Apply sudden death.
2. Stir the survivors. Each is independently displaced with the configured probability to one uniformly chosen adjacent hex. Stirring costs no energy. A survivor with no neighbors stays in its cell.
3. Add food income.
4. Allocate food simultaneously.
5. Pay the mass-dependent persistence cost and one energy-input connection charge. Inability to pay is fatal.
6. Draw a reproduction attempt with probability sigmoid(b + wE × E). The two inherited coefficients are bias b and energy weight wE. E is raw stored energy after persistence. A division succeeds if the reproduction fee is affordable, both products meet minimum mass and both energy stores fit their new capacities. Pay the fee, set aside the configured division loss for recycling, and split remaining mass and energy by offspring share. A failed attempt loses no mass and pays the failed-attempt fee.
7. Adults that did not divide successfully attempt growth with the configured probability. Gaining mass ΔM costs ΔM × foodPerMass × energyPerFood × (1 + growthSpread). A failed growth attempt pays the failed-attempt fee. A failed action pays at most its configured fraction of the full fee and at most the energy on hand.
8. Add newborns and return dead bodies and division losses as local food for the next tick.

## Adaptive copying

Every entity carries a mutation rectangle. Its height h is the error probability per nonzero coefficient. Its width w is the relative step half-width. On an error, a coefficient x is copied as x × (1 + (2U − 1)w), with U uniform on [0,1). Each eligible coefficient gets independent draws. A zero coefficient stays zero.

Each attempted division selects height or width with equal probability. A failure multiplies the selected dimension by k for the parent alone. Height saturates at 1. A success copies the daughter's coefficients using the parent's pre-attempt rectangle, then divides the selected dimension by k. The daughter inherits the resulting pair exactly. With daughter-only tightening the parent keeps its prior pair. With shared tightening the parent also receives the tighter pair. The parent's bias and energy weight stay as they were. Skipped attempts leave the rectangle alone.

The floors are independent. Founder values and later adjustments are bounded below by the configured minimum for each axis. The defaults are h = 0.55, w = 2, minimum h = 0.001 (0.1% copying-error probability), and minimum w = 0.3 (±30% relative step). The default factor is k = 1.1 and the default recipient is daughter only. Zero removes the configured floor for that axis. Numerical bounds keep the pair positive and finite. The engine counts selected axes by outcome, height saturation, representational limits, coefficient error draws and actual changes. If a copy overflows, the engine resamples within the representable portion of the multiplier interval.

See the [engine guide](simplified-evo-dish/README.md) for reproduction traces and CLI usage.
