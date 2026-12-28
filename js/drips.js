// Water on the glass. Wiping fog gathers its water: a finger pushes it along and
// leaves beads under the line. Heavy beads run down, clear a trail, collect more
// water and swallow the beads they meet. No browser APIs except in draw(), so
// the behaviour can be unit-tested.

const MAX_BEADS = 240;
const MAX_RADIUS = 9;
const SHRINK = 0.045;    // px of radius lost per second to the air
const PER_AREA = 0.075;  // bead volume (radius cubed) from each square pixel of fog

const volume = (r) => r ** 3;

export class Drips {
  /**
   * skim(x, y, radius) takes the water out of the fog there and returns how much
   * there was, in square pixels. stamp(x, y, radius) clears the fog.
   */
  constructor({ skim, stamp, random = Math.random, still = false }) {
    this.skim = skim; this.stamp = stamp; this.random = random;
    this.still = still;   // reduced motion: beads form but never run
    this.amount = 0.5;    // 0 is off
    this.beads = [];
    this.height = Infinity;
  }

  setAmount(value) {
    this.amount = value;
    if (!value) this.clear();
  }

  clear() { this.beads = []; this.changed = true; }

  /** Dry up everything on the glass now; water that arrives later stays. */
  dry(ms) { for (const b of this.beads) b.drying = b.r / Math.max(1, ms); }

  /** Follow the glass when the window changes size, as FogGlass does. */
  resize(width, height) {
    if (this.width && (width !== this.width || height !== this.height)) {
      const k = Math.max(width / this.width, height / this.height);
      for (const b of this.beads) {
        b.x = (b.x - this.width / 2) * k + width / 2;
        b.y = (b.y - this.height / 2) * k + height / 2;
      }
    }
    this.width = width; this.height = height;
  }

  /** One fingertip's worth of water, for the length of a stroke. */
  finger() {
    let held = 0, last = null, travelled = 0, next = 0;
    const leave = (share) => {
      const r = Math.cbrt(held * share);
      if (r < 0.9) return;
      held -= volume(this.#add(last.x + (this.random() - 0.5) * last.r * 0.5, last.y + last.r * 0.96, r).r);
    };
    return {
      wipe: (x, y, r) => {
        if (!this.amount) return;
        held += this.skim(x, y, r) * PER_AREA * this.amount;
        // The finger sweeps up beads in its way, so water collects at the low end.
        this.beads = this.beads.filter((b) => {
          if (Math.hypot(b.x - x, b.y - y) > r * 0.86) return true;
          held += volume(b.r);
          this.changed = true;
          return false;
        });
        if (last) travelled += Math.hypot(x - last.x, y - last.y);
        last = { x, y, r };
        if (travelled < next) return;
        if (next) leave(0.35 + this.random() * 0.6);
        travelled = 0;
        next = 12 + r * 0.3 + this.random() * 42;
      },
      lift: () => { if (last) leave(1); held = 0; last = null; travelled = next = 0; },
    };
  }

  /** Breath condenses on beads that are already there. */
  feed(x, y, radius, amount) {
    for (const b of this.beads) {
      if (Math.hypot(b.x - x, b.y - y) < radius) this.#grow(b, amount * 14 * this.amount);
    }
  }

  #add(x, y, r) {
    if (this.beads.length >= MAX_BEADS) this.beads.splice(Math.max(0, this.beads.findIndex((b) => !b.speed)), 1);
    const bead = {
      x, y, r: Math.min(r, MAX_RADIUS), speed: 0, drying: 0,
      grip: 3.9 + this.random() * 1.8,  // radius at which its weight wins
      bend: 0.012 + this.random() * 0.026, lean: this.random() * 6.28, kink: (this.random() - 0.5) * 2.4,
      phase: this.random() * 100, trail: 0, drop: 20 + this.random() * 50,
    };
    this.beads.push(bead);
    this.changed = true;
    return bead;
  }

  #grow(b, extra) { b.r = Math.min(MAX_RADIUS, Math.cbrt(Math.max(0, volume(b.r) + extra))); }

  /** Advance by dt milliseconds. Returns true when something visible changed. */
  step(dt) {
    const s = Math.min(dt, 50) / 1000;
    for (const b of [...this.beads]) {
      b.r -= SHRINK * s + b.drying * Math.min(dt, 50);
      if (b.drying) this.changed = true;
      if (this.still || b.r <= 0.6) continue;
      // Once moving, a bead keeps going until it is clearly too light.
      if (b.r > (b.speed ? b.grip * 0.72 : b.grip)) this.#run(b, s); else b.speed = 0;
    }
    const before = this.beads.length;
    this.beads = this.beads.filter((b) => b.r > 0.6 && !b.gone && b.y - b.r < this.height);
    const changed = this.changed || before !== this.beads.length;
    this.changed = false;
    return changed;
  }

  #run(b, s) {
    // Water on glass sticks and slips instead of falling smoothly.
    b.phase += s;
    const slip = 0.55 + 0.45 * Math.sin(b.phase * 2.3) * Math.sin(b.phase * 0.9 + 1.7);
    const target = 9 + 58 * (b.r / 5) ** 2 * slip;
    b.speed += (target - b.speed) * (1 - Math.exp(-s / 0.18));
    let left = b.speed * s;
    while (left > 0) {
      const d = Math.min(left, b.r * 0.4);
      left -= d;
      b.y += d;
      // Mostly straight, with its own slow drift and an occasional kink.
      b.x += (Math.sin(b.y * b.bend + b.lean) * 0.07 + Math.max(0, Math.sin(b.y * b.bend * 2.7 + b.lean * 3) - 0.75) * b.kink) * d;
      b.trail += d;
      if (b.trail >= b.r * 0.4) {
        const gained = this.skim(b.x, b.y, b.r * 0.8) * PER_AREA * this.amount;
        this.stamp(b.x, b.y, b.r * 0.8);
        this.#grow(b, gained - 0.022 * b.r * b.r * b.trail); // the trail stays wet
        b.trail = 0;
      }
      b.drop -= d;
      if (b.drop <= 0) {
        const r = 0.9 + this.random() * 0.9;
        this.#grow(b, -volume(r));
        this.#add(b.x + (this.random() - 0.5) * b.r * 0.5, b.y - b.r - r, r);
        b.drop = 24 + this.random() * 60;
      }
      for (const other of this.beads) {
        // Only swallow what is level or below, not the droplets just left behind.
        if (other === b || other.gone || other.y < b.y - b.r * 0.5) continue;
        if (Math.hypot(other.x - b.x, other.y - b.y) > b.r + other.r) continue;
        this.#grow(b, volume(other.r));
        other.gone = true;
      }
    }
    this.changed = true;
  }

  /**
   * Draw over the fog. scene is a small blurred picture of the whole glass; a
   * bead is a tiny lens, so it shows that picture upside down.
   */
  draw(ctx, scale, scene, width, height) {
    if (!this.beads.length) return;
    this.sprite ??= makeSprite();
    const kx = scene.width / width, ky = scene.height / height;
    ctx.save();
    ctx.scale(scale, scale);
    for (const b of this.beads) {
      const rx = b.r * (1 - Math.min(0.14, b.speed / 700)), ry = b.r * (1 + Math.min(0.45, b.speed / 260));
      if (b.r > 1.6) {
        const reach = 26 + b.r * 9;
        const sw = Math.min(reach * 2, width), sh = Math.min(reach * 2, height);
        const sx = Math.min(width - sw, Math.max(0, b.x - sw / 2)), sy = Math.min(height - sh, Math.max(0, b.y - sh / 2));
        ctx.save();
        ctx.beginPath(); ctx.ellipse(b.x, b.y, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
        ctx.translate(b.x, b.y); ctx.scale(-1, -1);
        ctx.drawImage(scene, sx * kx, sy * ky, sw * kx, sh * ky, -rx, -ry, rx * 2, ry * 2);
        ctx.restore();
      }
      ctx.drawImage(this.sprite, b.x - rx * 1.25, b.y - ry * 1.25, rx * 2.5, ry * 2.5);
    }
    ctx.restore();
  }
}

/** Light and shade of one bead: dark upper rim, bright lower edge, one glint. */
function makeSprite() {
  const el = document.createElement('canvas');
  el.width = el.height = 80;
  const ctx = el.getContext('2d');
  const disc = (x, y, r, stops) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    ctx.fillStyle = g;
  };
  disc(40, 43, 36, [[0.78, 'rgba(8,26,30,.34)'], [1, 'rgba(8,26,30,0)']]); // soft shadow below
  ctx.beginPath(); ctx.arc(40, 40, 40, 0, Math.PI * 2); ctx.arc(40, 40, 31.5, 0, Math.PI * 2, true); ctx.fill();
  ctx.beginPath(); ctx.arc(40, 40, 32, 0, Math.PI * 2); ctx.clip();
  disc(40, 50, 44, [[0.4, 'rgba(6,22,26,0)'], [1, 'rgba(6,22,26,.62)']]);
  ctx.fillRect(0, 0, 80, 80);
  disc(40, 62, 24, [[0, 'rgba(255,255,255,.5)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(0, 0, 80, 80);
  disc(30, 26, 8, [[0, 'rgba(255,255,255,.95)'], [0.45, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(0, 0, 80, 80);
  return el;
}
