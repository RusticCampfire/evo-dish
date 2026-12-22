// Retained v0.7.0 generator and division checks.
const UINT32 = 4294967296;

function avalanche(value) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

class Random {
  constructor() {
    this.state = new Uint32Array(4);
  }

  reseed(globalSeed, salt) {
    for (let i = 0; i < 4; i++) {
      this.state[i] = avalanche((globalSeed[i] + salt[i] + Math.imul(i + 1, 0x9e3779b9)) >>> 0);
    }
    if (this.state.every(value => value === 0)) this.state[0] = 1;
  }

  word() {
    const s = this.state;
    const rotated = Math.imul(s[1], 5);
    const result = Math.imul((rotated << 7) | (rotated >>> 25), 9);
    const shift = s[1] << 9;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= shift;
    s[3] = (s[3] << 11) | (s[3] >>> 21);
    return result >>> 0;
  }

  unit() {
    return ((this.word() >>> 5) * 67108864 + (this.word() >>> 6)) / 9007199254740992;
  }

  logUniform() {
    // Leading zero words let very small probabilities remain sampleable.
    let zeroWords = 0;
    let high = this.word();
    while (high === 0) {
      zeroWords++;
      high = this.word();
    }
    return Math.log((high + this.word() / UINT32) / UINT32) - zeroWords * 32 * Math.LN2;
  }
}

function chooseActivity(logit, random, rareOdds = Math.exp(-Math.abs(logit))) {
  const rare = random.unit() < rareOdds / (1 + rareOdds);
  return logit < 0 ? rare : !rare;
}

function fits(amount, capacity) {
  return Number.isFinite(amount) && (amount <= capacity || amount - capacity <= 4 * Number.EPSILON * amount);
}

export {Random, chooseActivity, fits};
