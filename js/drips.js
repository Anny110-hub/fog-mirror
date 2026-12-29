// Water on the glass. Wiping fog gathers its water: a finger pushes it along and
// leaves beads under the line. A bead stays put while the glass can hold it. Once
// its weight wins it runs down, clears a trail, collects more water and merges with
// the beads it meets. No browser APIs except in draw(), so it can be unit-tested.
//
// Forces on a bead of radius r: weight grows with r^3, the grip of the glass on its
// edge with r, and drag with r x speed. So it runs at about PULL x (r^2 - grip^2).

const MAX_BEADS = 240;
const MAX_RADIUS = 12;
const PER_AREA = 0.075;  // bead volume (radius cubed) from each square pixel of fog
const DRYING = 0.09;     // px^2 of radius squared lost per second to the air
const GRIP = 4.7;        // radius an average spot of dry glass can just hold
const MOVING = 0.8;      // share of that grip left once a bead is moving
const PULL = 8;          // speed gained per px^2 above the grip
const TOP_SPEED = 400;   // px per second
const CELL = 6;          // px, grid of glass that is still wet from a trail
const WET_FOR = 25;      // seconds a trail stays slippery

const volume = (r) => r ** 3;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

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
    this.clock = 0;
    this.seed = random() * 1000;
  }

  setAmount(value) {
    this.amount = value;
    if (!value) this.clear();
  }

  clear() { this.beads = []; this.wet?.fill(-WET_FOR); this.changed = true; }

  /** Dry up everything on the glass now; water that arrives later stays. */
  dry(ms) {
    for (const b of this.beads) b.drying = b.r / Math.max(1, ms);
    this.wet?.fill(-WET_FOR);
  }

  /** Follow the glass when the window changes size, as FogGlass does. */
  resize(width, height) {
    if (width === this.width && height === this.height) return;
    if (this.width) {
      const k = Math.max(width / this.width, height / this.height);
      for (const b of this.beads) {
        b.x = (b.x - this.width / 2) * k + width / 2;
        b.y = (b.y - this.height / 2) * k + height / 2;
      }
    }
    this.width = width; this.height = height;
    this.columns = Math.ceil(width / CELL); this.rows = Math.ceil(height / CELL);
    this.wet = new Float32Array(this.columns * this.rows).fill(-WET_FOR); // when each spot was last wetted
    this.changed = true;
  }

  /** One fingertip's worth of water, for the length of a stroke. */
  finger() {
    let held = 0, last = null, travelled = 0, next = 0;
    const leave = (share) => {
      const r = Math.min(MAX_RADIUS, Math.cbrt(held * share));
      if (!this.amount || r < 0.9) return;
      held -= volume(r);
      // Part of it hangs there at once; the rest seeps down from the wet line above.
      const bead = this.#add(last.x + (this.random() - 0.5) * last.r * 0.5, last.y + last.r * 0.96, r * 0.8);
      bead.seep = volume(r) - volume(bead.r);
      bead.pace = 0.4 + this.random() * 3;
      this.#settle(bead);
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

  /** True while any drop is running down. */
  get running() { return this.beads.some((b) => b.speed); }

  /** Breath condenses on beads that are already there, more on larger ones. */
  feed(x, y, radius, amount) {
    for (const b of [...this.beads]) {
      if (b.gone || Math.hypot(b.x - x, b.y - y) >= radius) continue;
      this.#grow(b, amount * 1.2 * b.r * b.r * this.amount);
      this.#settle(b);
    }
  }

  #add(x, y, r) {
    if (this.beads.length >= MAX_BEADS) {
      // Make room by giving up the smallest bead, which is missed least.
      this.beads.splice(this.beads.reduce((least, b, i, all) => (b.r < all[least].r ? i : least), 0), 1);
    }
    const bead = {
      x, y, r: Math.min(r, MAX_RADIUS), speed: 0, drying: 0,
      seep: 0, pace: 1,                  // volume still on its way here, and seconds it takes
      side: 0, aim: 0, turn: 0,          // sideways px per px down, where it is heading, px until it changes
      slide: 0,                          // sideways distance still to go after a merge
      tall: 1, spring: 0,                // stretch of its shape, and how fast that changes
      wide: 0.94 + this.random() * 0.12, // no two beads are quite round
      trail: 0, drop: 15 + this.random() * 35,
    };
    this.beads.push(bead);
    this.changed = true;
    return bead;
  }

  #grow(b, extra) { b.r = Math.min(MAX_RADIUS, Math.cbrt(Math.max(0, volume(b.r) + extra))); this.changed = true; }

  /** Two beads become one: water, momentum and centre of mass carry over. */
  #merge(b, other) {
    const mine = volume(b.r), theirs = volume(other.r), share = theirs / (mine + theirs);
    b.speed += (other.speed - b.speed) * share;
    if (b.speed) b.slide += (other.x - b.x) * share;
    else { b.x += (other.x - b.x) * share; b.y += (other.y - b.y) * share; }
    b.drying = Math.min(b.drying, other.drying);
    b.seep += other.seep;
    if (!this.still) b.spring += 9 * share; // the new drop wobbles
    this.#grow(b, theirs);
    other.gone = true;
  }

  /** A bead that has grown or just landed joins any bead it now touches. */
  #settle(b) {
    let joined = false;
    for (const other of this.beads) {
      if (other === b || other.gone || !touching(b, other)) continue;
      this.#merge(b, other);
      joined = true;
    }
    if (joined) this.beads = this.beads.filter((o) => !o.gone);
  }

  /** 0 is dry glass, 1 is a fresh trail. */
  #wetness(x, y) {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    if (!this.wet || i < 0 || j < 0 || i >= this.columns || j >= this.rows) return 0;
    return Math.max(0, 1 - (this.clock - this.wet[j * this.columns + i]) / WET_FOR);
  }

  /** Radius the glass can hold here. Dirt and scratches make it uneven; water makes it slippery. */
  #grip(x, y) {
    const gx = x / 22, gy = y / 22, i = Math.floor(gx), j = Math.floor(gy);
    const u = (gx - i) ** 2 * (3 - 2 * (gx - i)), v = (gy - j) ** 2 * (3 - 2 * (gy - j));
    const at = (a, b) => { const n = Math.sin(a * 127.1 + b * 311.7 + this.seed) * 43758.5453; return n - Math.floor(n); };
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return GRIP * (0.68 + 0.7 * (top + (low - top) * v)) * (1 - 0.4 * this.#wetness(x, y));
  }

  /** Advance by dt milliseconds. Returns true when something visible changed. */
  step(dt) {
    const ms = clamp(dt, 0, 50), s = ms / 1000;
    this.clock += s;
    for (const b of [...this.beads]) {
      if (b.gone) continue; // swallowed earlier in this step
      b.r = Math.sqrt(Math.max(0, b.r * b.r - DRYING * s)) - b.drying * ms;
      if (b.drying) { this.changed = true; b.seep = 0; }
      if (b.seep > 0.01) {
        const arrived = b.seep * (1 - Math.exp(-s / b.pace));
        b.seep = b.speed ? 0 : b.seep - arrived; // once it runs, it leaves the rest behind
        this.#grow(b, arrived);
      }
      if (this.still || b.r <= 0.6) continue;
      if (b.speed || b.r > this.#grip(b.x, b.y)) this.#run(b, s);
      this.#wobble(b, s);
    }
    const before = this.beads.length;
    this.beads = this.beads.filter((b) => b.r > 0.6 && !b.gone && b.y - b.r * 3 < this.height);
    const changed = this.changed || before !== this.beads.length;
    this.changed = false;
    return changed;
  }

  /** Surface tension pulls the shape back like a spring; speed draws it out. */
  #wobble(b, s) {
    const rest = 1 + b.r * 0.012 + Math.min(0.9, b.speed / 190);
    b.spring += ((rest - b.tall) * 620 - b.spring * 17) * s;
    b.tall = clamp(b.tall + b.spring * s, 0.8, 2.2);
    if (Math.abs(b.spring) > 0.05) this.changed = true;
  }

  #run(b, s) {
    const hold = this.#grip(b.x, b.y) * MOVING;
    const pull = PULL * (b.r * b.r - hold * hold);
    const target = pull > 0 ? TOP_SPEED * (1 - Math.exp(-pull / TOP_SPEED)) : 0;
    // Heavier drops take longer to speed up and to stop.
    b.speed += (target - b.speed) * (1 - Math.exp(-s / (0.05 + 0.012 * b.r)));
    this.changed = true;
    if (b.speed < 3 && target < 3) { b.speed = 0; b.slide = 0; return; }

    let left = b.speed * s;
    const slide = b.slide * (1 - Math.exp(-s / 0.05)), whole = left;
    b.slide -= slide;
    while (left > 0) {
      const d = Math.min(left, b.r * 0.4);
      left -= d;
      this.#steer(b, d);
      b.y += d;
      b.x += b.side * d + slide * (d / whole);
      b.trail += d;
      if (b.trail >= b.r * 0.4) this.#leaveTrail(b);
      b.drop -= d;
      if (b.drop <= 0) this.#leaveDroplet(b);
      for (const other of this.beads) {
        // Only swallow what is level or below, not the droplets just left behind.
        if (other === b || other.gone || other.y < b.y - b.r * 0.5 || !touching(b, other)) continue;
        this.#merge(b, other);
      }
      if (b.r <= 0.6) return;
    }
  }

  /** Nearly straight down, nudged by uneven glass and drawn into wet trails. */
  #steer(b, d) {
    b.turn -= d;
    if (b.turn <= 0) {
      const kink = this.random() < 0.2 ? 0.5 : 0.12;
      b.aim = (this.random() - 0.5) * 2 * kink;
      b.turn = 8 + this.random() * (kink > 0.2 ? 10 : 50);
    }
    const reach = b.r + CELL * 0.5, ahead = b.y + b.r + 2;
    const right = this.#wetness(b.x + reach, ahead), here = this.#wetness(b.x, ahead), left = this.#wetness(b.x - reach, ahead);
    const aim = b.aim * (1 - 0.8 * here) + (right - left) * 0.7;
    b.side += (aim - b.side) * (1 - Math.exp(-d / 5));
  }

  #leaveTrail(b) {
    const film = 0.034 * (1 - 0.6 * this.#wetness(b.x, b.y)); // less is lost on glass that is already wet
    const gained = this.skim(b.x, b.y, b.r * 0.66) * PER_AREA * this.amount;
    this.stamp(b.x, b.y, b.r * 0.66);
    this.#grow(b, gained - film * b.r * b.r * b.trail);
    b.trail = 0;
    const reach = b.r * 0.6;
    for (let j = Math.floor((b.y - reach) / CELL); j <= (b.y + reach) / CELL; j++) {
      for (let i = Math.floor((b.x - reach) / CELL); i <= (b.x + reach) / CELL; i++) {
        if (i >= 0 && j >= 0 && i < this.columns && j < this.rows) this.wet[j * this.columns + i] = this.clock;
      }
    }
  }

  /** The thin tail breaks up into droplets, larger ones behind a larger drop. */
  #leaveDroplet(b) {
    const r = Math.min(b.r * 0.45, 0.7 + this.random() ** 2 * b.r * 0.3);
    b.drop = b.r * (3 + this.random() * 9);
    if (r < 0.75) return;
    this.#grow(b, -volume(r));
    const up = b.r * b.tall + r;
    const left = this.#add(b.x - b.side * up + (this.random() - 0.5) * b.r * 0.4, b.y - up, r);
    left.drying = b.drying && left.r * (b.drying / b.r);
  }

  /**
   * Draw over the fog. scene is a small sharp picture of the whole glass, and
   * version changes when it does. A drop is a tiny wide-angle lens, so it shows that
   * picture upside down. Cutting out every drop is slow on small graphics chips, so
   * a few finished drops are prepared and each bead is one stretched copy of those.
   */
  draw(ctx, scale, scene, width, height, version) {
    if (!this.beads.length) return;
    this.sheet ??= new DropSheet();
    if (this.sheet.version !== version) this.sheet.refresh(scene, version);
    const { canvas } = this.sheet;
    ctx.save();
    for (const b of this.beads) {
      const shape = b.tall < 1.12 ? 0 : b.tall < 1.4 ? 1 : b.tall < 1.72 ? 2 : 3;
      const view = clamp(Math.floor((b.x / width) * VIEWS), 0, VIEWS - 1);
      const u = b.r / HEAD, k = upper(b.tall) / upper(SHAPES[shape]);
      const w = CELL_W * u * b.wide;
      ctx.setTransform(scale, 0, b.side * scale, scale, b.x * scale, b.y * scale); // the tail leans back along its path
      ctx.drawImage(canvas, view * CELL_W, shape * CELL_H, CELL_W, CELL_H, -w / 2, -HEAD_Y * u * k, w, CELL_H * u * k);
    }
    ctx.restore();
  }
}

/** Slightly overlapping, so beads that only just graze stay apart. */
function touching(a, b) { return Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.94; }

// The prepared drops: one row for each amount of stretch, one column for each third of the glass.
const SHAPES = [1.04, 1.25, 1.55, 1.9], VIEWS = 3;
const HEAD = 18, CELL_W = 48, CELL_H = 96, HEAD_Y = 70;

/** Height above the middle of the head, in head radii. */
function upper(tall) { return 1 + (tall - 1) * 1.7; }

class DropSheet {
  constructor() {
    const make = () => {
      const el = document.createElement('canvas');
      el.width = CELL_W * VIEWS; el.height = CELL_H * SHAPES.length;
      return el.getContext('2d');
    };
    this.ctx = make(); this.canvas = this.ctx.canvas;
    this.cut = make(); this.shade = make();
    this.#each((x, y, tall) => {
      const outline = dropOutline(x, y, tall);
      this.cut.fill(outline);
      paintShade(this.shade, outline, x, y, tall);
    });
  }

  #each(paint) {
    SHAPES.forEach((tall, row) => {
      for (let view = 0; view < VIEWS; view++) paint((view + 0.5) * CELL_W, row * CELL_H + HEAD_Y, tall, view);
    });
  }

  refresh(scene, version) {
    this.version = version;
    const { ctx, canvas } = this;
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.cut.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    this.#each((x, y, tall, view) => {
      const up = HEAD * upper(tall), sw = scene.width * 0.5;
      ctx.save();
      ctx.translate(x, y + (HEAD - up) / 2); ctx.scale(-1, -1);
      ctx.drawImage(scene, (scene.width - sw) * view / (VIEWS - 1), 0, sw, scene.height, -HEAD, -(HEAD + up) / 2 - 2, HEAD * 2, HEAD + up + 4);
      ctx.restore();
    });
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.shade.canvas, 0, 0, canvas.width, canvas.height);
  }
}

function dropOutline(x, y, tall) {
  const path = new Path2D(), stretch = tall - 1;
  const rx = HEAD * tall ** -0.35, up = HEAD * upper(tall), down = HEAD * (1 + stretch * 0.12), neck = rx * 0.55 / (1 + stretch * 2.2);
  path.moveTo(x, y - up);
  path.bezierCurveTo(x + neck, y - up, x + rx, y - up * 0.5, x + rx, y);
  path.bezierCurveTo(x + rx, y + down * 0.56, x + rx * 0.56, y + down, x, y + down);
  path.bezierCurveTo(x - rx * 0.56, y + down, x - rx, y + down * 0.56, x - rx, y);
  path.bezierCurveTo(x - rx, y - up * 0.5, x - neck, y - up, x, y - up);
  path.closePath();
  return path;
}

/** Shadow on the glass, light and shade inside the drop, its edge and one glint. */
function paintShade(ctx, outline, x, y, tall) {
  const up = HEAD * upper(tall), box = [x - CELL_W / 2, y - HEAD_Y, CELL_W, CELL_H];
  const disc = (dx, dy, r, stops) => {
    const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
    for (const [at, colour] of stops) g.addColorStop(at, colour);
    ctx.fillStyle = g;
  };
  ctx.save(); ctx.translate(0, HEAD * 0.16); ctx.fillStyle = 'rgba(8,26,30,.22)'; ctx.fill(outline); ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fill(outline); ctx.restore();
  ctx.save();
  ctx.clip(outline);
  // A drop bends light from above to its lower edge, and is dark along the top.
  const dark = ctx.createLinearGradient(0, y - up, 0, y + HEAD * 0.4);
  dark.addColorStop(0, 'rgba(6,22,26,.55)'); dark.addColorStop(1, 'rgba(6,22,26,0)');
  ctx.fillStyle = dark; ctx.fillRect(...box);
  disc(0, HEAD * 0.2, HEAD * 1.15, [[0.55, 'rgba(6,22,26,0)'], [1, 'rgba(6,22,26,.5)']]); ctx.fillRect(x - HEAD, y, HEAD * 2, HEAD * 1.3);
  disc(0, HEAD * 0.72, HEAD * 0.7, [[0, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]); ctx.fillRect(...box);
  ctx.restore();
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(6,22,26,.38)'; ctx.stroke(outline);
  disc(-HEAD * 0.32, -HEAD * 0.42, HEAD * 0.3, [[0, 'rgba(255,255,255,.95)'], [0.4, 'rgba(255,255,255,.8)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(...box);
}
