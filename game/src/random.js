// A small seeded random generator (mulberry32). A run seeds it once, and the
// screenshot modes reseed it with a fixed seed, so a staged scene renders the
// same way every time it is opened.

export class Random {
  constructor(seed = 1) {
    this.state = seed >>> 0;
  }

  reseed(seed) {
    this.state = seed >>> 0;
  }

  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + this.next() * (max - min);
  }

  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }

  pick(items) {
    return items[Math.floor(this.next() * items.length)];
  }

  chance(probability) {
    return this.next() < probability;
  }

  angle() {
    return this.next() * Math.PI * 2;
  }
}

// The one generator the whole game shares.
export const rng = new Random(Date.now() % 2147483647);
