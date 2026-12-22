// Geometry in world units. The grid below is only a search index.
const TAU = 2 * Math.PI;
export function reach(mass, density) {
  const r = Math.cbrt((3 / (4 * Math.PI)) * mass / density);
  if (!(r > 0) || !Number.isFinite(r)) throw new RangeError("Body radius outside numerical range.");
  return r;
}

function inside(x, y, radius) {
  return x*x + y*y <= radius*radius;
}

export function uniformPoint(radius, random) {
  const d = radius * Math.sqrt(random.unit());
  const a = TAU * random.unit();
  return {x: d * Math.cos(a), y: d * Math.sin(a)};
}

// The smaller of the two discs makes rejection efficient even at the wall.
// A projected or clamped deposit would spuriously concentrate food on the rim.
function location(radius, region, random) {
  if (!region) return uniformPoint(radius, random);
  const {x, y, r} = region;
  if (r >= radius) {
    for (;;) {
      const p = uniformPoint(radius, random);
      if (inside(p.x-x, p.y-y, r)) return p;
    }
  }
  for (;;) {
    const p = uniformPoint(r, random);
    p.x += x;
    p.y += y;
    if (inside(p.x, p.y, radius)) return p;
  }
}

// Move only to the first outward intersection. The second form of the
// quadratic avoids cancellation on short outward trips near the rim.
export function displace(body, heading, distance, radius) {
  if (!distance) return false;
  const dx = Math.cos(heading), dy = Math.sin(heading);
  const {x, y} = body;
  let nx = x + dx * distance, ny = y + dy * distance;
  const hit = !inside(nx, ny, radius);
  if (hit) {
    const dot = x * dx + y * dy;
    const c = Math.max(0, radius*radius - (x*x+y*y));
    const root = Math.sqrt(dot*dot + c);
    const t = dot > 0 ? c / (dot + root) : root - dot;
    nx = x + t * dx;
    ny = y + t * dy;
    if (!inside(nx, ny, radius)) {
      const k = (1 - 2*Number.EPSILON) * radius / Math.hypot(nx,ny);
      nx *= k;
      ny *= k;
    }
  }
  body.x = nx;
  body.y = ny;
  return hit;
}

// Snap rounding noise around integral products (e.g. 0.14 × 100) to
// avoid a phantom pellet and two extra random draws. Keep tiny deposits.
export function pelletCountFor(amount, density) {
  if (amount === 0) return 0;
  const n = amount * density;
  const integer = Math.round(n);
  return integer >= 1 && Math.abs(n - integer) <= 4 * Number.EPSILON * n
    ? integer : Math.max(1, Math.ceil(n));
}

export function depositFood(pellets, amount, region, settings, random) {
  if (amount === 0) return 0;
  if (!(amount > 0 && Number.isFinite(amount))) throw new RangeError("Invalid food amount.");
  const {pelletsPerFood} = settings.params;
  const count = pelletCountFor(amount, pelletsPerFood);
  // Incoming and initial food use full pieces and at most one smaller
  // remainder. Keep recycled material evenly spread within its footprint.
  const piece = region || count === 1 || Math.abs(amount * pelletsPerFood - count) <= 4 * Number.EPSILON * count
    ? amount / count : 1 / pelletsPerFood;
  if (!(piece > 0) || !Number.isSafeInteger(count) || count > 0xffffffff - pellets.length)
    throw new RangeError("The chosen pellet size cannot represent this deposit.");
  // Give the final pellet the residual. No fractional mass waits off the dish.
  for (let i=0; i<count; i++) {
    const p = location(settings.setup.radius, region, random);
    p.food = i === count-1 ? amount - i * piece : piece;
    pellets.push(p);
  }
  return count;
}

export class PelletIndex {
  constructor(radius, pellets) {
    this.radius = radius;
    this.side = Math.max(1, Math.min(128, Math.ceil(Math.sqrt(pellets.length/3))));
    this.scale = this.side / (2 * radius);
    this.bins = new Array(this.side*this.side);
    for (const p of pellets) {
      const key = this.bin(p.y) * this.side + this.bin(p.x);
      (this.bins[key] ??= []).push(p);
    }
  }
  bin(x) {
    return Math.min(this.side - 1, Math.max(0, Math.floor((x+this.radius)*this.scale)));
  }
  within(x,y,r) {
    const out = [];
    const x0=this.bin(x-r), x1=this.bin(x+r), y0=this.bin(y-r), y1=this.bin(y+r);
    for (let j=y0; j<=y1; j++) for (let i=x0; i<=x1; i++) {
      const bin = this.bins[j*this.side+i];
      if (bin) for (const p of bin) {
        if (p.food > 0 && inside(x-p.x, y-p.y, r)) out.push(p);
      }
    }
    return out;
  }
}

// The feeding footprint is immutable during feeding. Choose among pellets
// uniformly, even when their remaining values differ. Lazily remove depleted
// candidates by swapping with the last one and drawing again.
function choose(pool, random) {
  while (pool.length) {
    const i = pool.length === 1 ? 0 : Math.floor(random.unit()*pool.length);
    const p = pool[i];
    if (p.food > 0) return p;
    pool[i] = pool[pool.length-1];
    pool.pop();
  }
}

export function feed(entities, pellets, settings, random) {
  const {energyCapacity, energyPerFood} = settings.params;
  const counts = {foodConsumed:0, fed:0, contestedClaims:0, feedingRounds:0};
  if (!entities.length || !pellets.length) return counts;
  const index = new PelletIndex(settings.setup.radius, pellets);
  const active = [];
  for (const body of entities) {
    const capacity = energyCapacity*body.mass;
    if (body.energy >= capacity) continue;
    const pool = index.within(body.x, body.y, body.r);
    if (pool.length) active.push({body, capacity, pool});
  }
  // Random choices follow ID order, never the order of the spatial buckets.
  active.sort((a,b) => a.body.id - b.body.id);
  counts.fed = active.length;
  const claims = new Map();
  while (active.length) {
    let n=0;
    for (const a of active) {
      if (a.body.energy >= a.capacity) continue;
      const p = choose(a.pool, random);
      if (!p) continue;
      active[n++] = a;
      const group = claims.get(p);
      if (group) group.push(a);
      else claims.set(p,[a]);
    }
    active.length = n;
    if (!n) break;
    counts.feedingRounds++;
    for (const [p,group] of claims) {
      const offer = p.food / group.length;
      if (offer === 0) throw new RangeError("A pellet share is below numerical range.");
      if (group.length > 1) counts.contestedClaims += group.length;
      let unused = 0;
      for (const {body,capacity} of group) {
        const demand = (capacity-body.energy)/energyPerFood;
        if (demand <= offer) {
          body.energy = capacity;
          unused += offer-demand;
        } else {
          body.energy = Math.min(capacity, body.energy + offer*energyPerFood);
        }
      }
      // When nobody fills, unused is exactly zero. Otherwise at least one
      // claimant filled. Thus no epsilon cutoff or step limit is needed.
      const left = Math.min(p.food, unused);
      counts.foodConsumed += p.food-left;
      p.food = left;
    }
    claims.clear();
  }
  let n=0;
  for (const p of pellets) if (p.food > 0) pellets[n++] = p;
  pellets.length = n;
  return counts;
}
