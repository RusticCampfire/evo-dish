import {initialFactors, inheritFactors, factorMedians} from "./factors.mjs?v=10";
import {Random, chooseActivity, fits} from "./numerics.mjs";
import {settingsFor} from "./settings.mjs?v=10";
import {reproduce} from "./mutation.mjs?v=10";

import {reach, uniformPoint, displace, depositFood, feed} from "./space.mjs?v=10";

const VERSION = "0.9.0";

function counters() {
  return {
    reproductionAttempts: 0, births: 0, growthAttempts: 0, growths: 0,
    suddenDeaths: 0, persistenceDeaths: 0, stirs: 0, wallHits: 0, fed: 0, contestedClaims: 0, feedingRounds: 0, mutations: 0,
    foodProduced: 0, foodConsumed: 0, foodRecycled: 0,
    coefficientCopies: 0, eligibleCopies: 0, errorDraws: 0,
    heightWidenings: 0, widthWidenings: 0, heightTightenings: 0, widthTightenings: 0,
    heightSaturations: 0, mutationRangeLimits: 0, copyRangeResamples: 0,
  };
}

function draw(probability, random) {
  return probability === 1 || (probability > 0 && random.unit() < probability);
}

function logit(b, wE, energy) {
  const product = wE * energy;
  return Number.isFinite(product) ? b + product : (wE + b / energy) * energy;
}

function failedAttempt(entity, fullCost, fraction) {
  if (fraction > 0) entity.energy -= Math.min(entity.energy, fullCost * fraction);
}

function grow(entity, params, density) {
  const gain = entity.mass * params.growthFraction;
  const mass = entity.mass + gain;
  const cost = gain * params.foodPerMass * params.energyPerFood * (1 + params.growthSpread);
  if (mass === entity.mass || entity.energy < cost) {
    failedAttempt(entity, cost, params.failedAttemptFraction);
    return false;
  }
  if (!Number.isFinite(mass)) throw new RangeError("Body mass exceeds the numerical range.");
  entity.mass = mass;
  entity.r = reach(mass, density);
  entity.energy -= cost;
  return true;
}

class Simulation {
  constructor({settings = {}, seed, digest, onAttempt}) {
    this.settings = settingsFor(settings);
    this.seed = seed;
    this.onAttempt = onAttempt;
    const bytes = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
    const words = Array.from({length: 8}, (_, i) => bytes.getUint32(4 * i, true));
    this.globalSeed = words.slice(0, 4);
    this.tickSalt = new Uint32Array(4);
    this.random = new Random();
    this.random.reseed(this.globalSeed, this.tickSalt);
    // Keep draws for factor inheritance separate from ecology and gene copying.
    this.factorRandom = new Random();
    this.factorRandom.reseed(this.globalSeed, words.slice(4));
    this.saltStream = new Random();
    this.saltStream.reseed(words.slice(4), this.tickSalt);
    const setup = this.settings.setup;
    this.tick = 0;
    this.nextId = 1;
    this.minMass = setup.initialMass * 0.01;
    this.pellets = [];
    this.releases = [];
    this.entities = [];
    this.makeFounders();
    depositFood(this.pellets, setup.initialFood, null, this.settings, this.random);
  }

  entity(position, mass, energy, genes, mutation, parent) {
    return {
      id: this.nextId++, parentId: parent?.id ?? null, generation: parent ? parent.generation + 1 : 0,
      bornAt: this.tick, x: position.x, y: position.y, mass,
      r: reach(mass, this.settings.setup.density), energy, genes, mutation,
    };
  }

  makeFounders() {
    const {setup, params} = this.settings;
    const {height, width, minHeight, minWidth} = this.settings.mutation;
    const founderMutation = {height: Math.max(height, minHeight), width: Math.max(width, minWidth)};
    const energy = Math.min(setup.initialEnergy, setup.initialMass * params.energyCapacity);
    for (let i = 0; i < setup.founders; i++) {
      const position = uniformPoint(setup.radius, this.random);
      const u = this.random.unit();
      const span = setup.biasHigh - setup.biasLow;
      const weightDraw = 2 * this.random.unit() - 1;
      const genes = {
        b: Number.isFinite(span) ? setup.biasLow + u * span : (1 - u) * setup.biasLow + u * setup.biasHigh,
        wE: setup.weightRange === 0 ? 0 : weightDraw * setup.weightRange,
      };
      const founder = this.entity(position, setup.initialMass, energy, genes, {...founderMutation});
      if (this.settings.mutation.factorInheritance !== "fixed") founder.factors = initialFactors(this.settings.mutation);
      this.entities.push(founder);
    }
  }

  divide(entity, stats) {
    const params = this.settings.params;
    const lost = entity.mass * params.divisionLoss;
    const remainingMass = entity.mass - lost;
    const remainingEnergy = entity.energy - params.reproductionCost;
    const childMass = remainingMass * params.offspringShare;
    const parentMass = remainingMass - childMass;
    const childEnergy = remainingEnergy * params.offspringShare;
    const parentEnergy = remainingEnergy - childEnergy;
    const success = remainingEnergy >= 0 && childMass >= this.minMass && parentMass >= this.minMass &&
      fits(childEnergy, childMass * params.energyCapacity) && fits(parentEnergy, parentMass * params.energyCapacity);
    const before = entity.mutation;
    const {axis, parentRectangle, childRectangle, childGenes} =
      reproduce(entity.genes, before, this.settings.mutation, success, this.random, stats, entity.factors);
    entity.mutation = parentRectangle;

    let child = null;
    if (success) {
      this.release(entity, lost); // pre-division footprint
      entity.mass = parentMass;
      entity.r = reach(parentMass, this.settings.setup.density);
      entity.energy = parentEnergy;
      child = this.entity(entity, childMass, childEnergy, childGenes, childRectangle, entity);
      if (entity.factors) {
        child.factors = inheritFactors(entity.factors, before, this.settings.mutation.factorInheritance, this.factorRandom);
      }
    } else {
      failedAttempt(entity, params.reproductionCost, params.failedAttemptFraction);
    }

    if (this.onAttempt) {
      this.onAttempt({
        tick: this.tick, parentId: entity.id, generation: entity.generation, success, axis,
        before: {...before}, after: {...parentRectangle},
        ...(entity.factors && {parentFactors: {...entity.factors}, childFactors: child && {...child.factors}}),
        child: child && {id: child.id, mutation: {...childRectangle}, copying: {...before}},
      });
    }
    return child;
  }


  step() {
    this.inTick = true;
    this.tick++;
    // The salt stream advances once per tick independently of the number of draws within a tick.
    for (let i = 0; i < this.tickSalt.length; i++) this.tickSalt[i] = this.saltStream.word();
    this.random.reseed(this.globalSeed, this.tickSalt);
    const {params} = this.settings;
    const stats = counters();

    // 1. Sudden death.
    const survivors = [];
    for (const entity of this.entities) {
      if (draw(params.suddenDeath, this.random)) {
        stats.suddenDeaths++;
        this.release(entity, entity.mass);
      } else {
        survivors.push(entity);
      }
    }

    // 2. Passive stirring precedes the food supply. There is no voluntary motion.
    if (params.leap > 0) for (const entity of survivors) {
      const angle = 2 * Math.PI * this.random.unit();
      if (displace(entity, angle, params.leap, this.settings.setup.radius)) stats.wallHits++;
      stats.stirs++;
    }

    // 3. Persistent pellet income. 4. Simultaneous feeding.
    depositFood(this.pellets, params.foodSupply, null, this.settings, this.random);
    stats.foodProduced = params.foodSupply;
    Object.assign(stats, feed(survivors, this.pellets, this.settings, this.random));

    // 5. Persistence. Every adult maintains exactly one energy connection.
    const adults = [];
    for (const entity of survivors) {
      const cost = params.persistence * entity.mass + params.connectionCost;
      if (entity.energy < cost) {
        this.release(entity, entity.mass);
        stats.persistenceDeaths++;
      } else {
        entity.energy -= cost;
        adults.push(entity);
      }
    }

    // 6. Reproduction from current raw energy.
    const newborns = [];
    const growthCandidates = [];
    for (const entity of adults) {
      const z = logit(entity.genes.b, entity.genes.wE, entity.energy);
      if (chooseActivity(z, this.random)) {
        stats.reproductionAttempts++;
        const child = this.divide(entity, stats);
        if (child) {
          newborns.push(child);
          stats.births++;
          continue;
        }
      }
      growthCandidates.push(entity);
    }

    // 7. A failed or unselected reproduction leaves the adult eligible for growth.
    for (const entity of growthCandidates) {
      if (draw(params.growthProbability, this.random)) {
        stats.growthAttempts++;
        if (grow(entity, params, this.settings.setup.density)) stats.growths++;
      }
    }

    // 8. Newborns and recycled mass enter after all actions.
    for (const child of newborns) adults.push(child);
    this.entities = adults;
    for (const region of this.releases) {
      const food = region.mass * params.foodPerMass;
      depositFood(this.pellets, food, region, this.settings, this.random);
      stats.foodRecycled += food;
    }
    this.releases.length = 0;
    this.inTick = false;
    return {tick: this.tick, population: adults.length, ...stats};
  }

  release({x,y,r}, mass) {
    if (mass > 0) this.releases.push({x,y,r,mass});
  }

  get foodStock() {
    let stock = 0;
    for (const p of this.pellets) stock += p.food;
    return stock;
  }

  // Internal, tick-boundary copy for the history viewer. Settings, genomes,
  // mutation rectangles and factors are replaced on edit, never mutated.
  fork() {
    if (this.inTick) throw new Error("Cannot copy an unfinished tick.");
    const copy = Object.assign(Object.create(Simulation.prototype), this, {
      tickSalt: this.tickSalt.slice(), releases: [], onAttempt: undefined,
      entities: this.entities.map(e => ({...e})), pellets: this.pellets.map(p => ({...p})),
    });
    for (const key of ["saltStream", "random", "factorRandom"]) {
      copy[key] = new Random();
      copy[key].state.set(this[key].state);
    }
    return copy;
  }

  // Tick-boundary checkpoints include all streams, even the one reseeded next tick.
  checkpoint() {
    if (this.inTick) throw new Error("Save only at a completed tick.");
    return structuredClone({
      engine: VERSION, tick:this.tick, nextId:this.nextId, seed:this.seed, settings:this.settings,
      globalSeed:this.globalSeed, tickSalt:[...this.tickSalt], saltStream:[...this.saltStream.state],
      random:[...this.random.state], factorRandom:[...this.factorRandom.state],
      entities:this.entities, pellets:this.pellets,
    });
  }

  restore(state) {
    const validWords = a => Array.isArray(a) && a.length === 4 &&
      a.every(v => Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
    const validRandom = a => validWords(a) && a.some(v=>v!==0);
    if (this.inTick || state?.engine !== VERSION || state.seed !== this.seed ||
        !Number.isSafeInteger(state.tick) || state.tick < 0 ||
        !Number.isSafeInteger(state.nextId) || state.nextId < 1 ||
        !validWords(state.globalSeed) || !state.globalSeed.every((v,i)=>v===this.globalSeed[i]) ||
        !validWords(state.tickSalt) || !validRandom(state.saltStream) ||
        !validRandom(state.random) || !validRandom(state.factorRandom) ||
        !Array.isArray(state.pellets) || !Array.isArray(state.entities))
      throw new Error("Invalid continuous-space checkpoint or seed.");
    const settings = settingsFor(state.settings);
    const {radius,density,initialMass} = settings.setup;
    const validPoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.y) &&
      Math.hypot(p.x,p.y) <= radius*(1+4*Number.EPSILON);
    let lastId=0;
    for (const e of state.entities) {
      if (!validPoint(e) || !Number.isSafeInteger(e.id) || e.id<=lastId || e.id>=state.nextId ||
          !Number.isSafeInteger(e.generation) || e.generation < 0 ||
          !(e.parentId === null || (Number.isSafeInteger(e.parentId) && e.parentId>0 && e.parentId<e.id)) ||
          !Number.isSafeInteger(e.bornAt) || e.bornAt<0 || e.bornAt>state.tick ||
          !Number.isFinite(e.mass) || e.mass < initialMass*.01 ||
          !Number.isFinite(e.energy) || e.energy < 0 ||
          !Number.isFinite(e.r) || Math.abs(e.r - reach(e.mass, density)) > 1e-14 * e.r ||
          !Number.isFinite(e.genes?.b) || !Number.isFinite(e.genes?.wE) ||
          Object.keys(e.genes).length!==2 || !(e.mutation?.height>0 && e.mutation.height<=1) ||
          !Number.isFinite(e.mutation.width) || e.mutation.width<=0 ||
          (settings.mutation.factorInheritance === "fixed" ? e.factors!==undefined :
            !Object.keys(initialFactors(settings.mutation)).every(k=>Number.isFinite(e.factors?.[k]) && e.factors[k]>=1)))
        throw new Error("Invalid checkpoint entity.");
      lastId=e.id;
    }
    for (const p of state.pellets) {
      if (!validPoint(p) || !Number.isFinite(p.food) || p.food<=0) throw new Error("Invalid checkpoint pellet.");
    }
    this.settings=settings;
    this.minMass=initialMass*.01;
    this.tick=state.tick;
    this.nextId=state.nextId;
    this.tickSalt.set(state.tickSalt);
    for (const k of ["saltStream","random","factorRandom"]) this[k].state.set(state[k]);
    this.entities=structuredClone(state.entities);
    this.pellets=structuredClone(state.pellets);
    this.releases=[];
    return this;
  }

  populationSummary() {
    const population = this.entities.length;
    if (population === 0) return {population, meanMass: null, meanEnergy: null, meanBias: null, meanEnergyWeight: null, meanMutationHeight: null, meanMutationWidth: null};
    let meanMass = 0, meanEnergy = 0, meanBias = 0, meanEnergyWeight = 0;
    let meanMutationHeight = 0, meanMutationWidth = 0, seen = 0;
    for (const entity of this.entities) {
      meanMass += entity.mass / population;
      meanEnergy += entity.energy / population;
      meanBias += entity.genes.b / population;
      meanEnergyWeight += entity.genes.wE / population;
      seen++;
      meanMutationHeight += (entity.mutation.height - meanMutationHeight) / seen;
      meanMutationWidth += (entity.mutation.width - meanMutationWidth) / seen;
    }
    const summary = {population, meanMass, meanEnergy, meanBias, meanEnergyWeight, meanMutationHeight, meanMutationWidth};
    if (this.entities[0].factors) summary.medianFactors = factorMedians(this.entities);
    return summary;
  }
}

export {Simulation, VERSION, counters};
