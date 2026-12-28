// Recognises blowing from the face alone; no microphone. Two shapes count:
//   pursed - lips pushed forward and narrow, as when blowing out a candle
//   open   - a round open mouth held still, the "haaa" that fogs a real mirror
// Mouths differ, so each face is compared with its own shape at rest. No browser
// APIs here, so it can be unit-tested.

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ramp = (v, from, to) => clamp01((v - from) / (to - from));
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

const HOLD = { pursed: 170, open: 380 }; // ms a shape must last; talking changes faster
const LEARN = 1000;                      // ms of a relaxed face needed at the start
const FORGET = 2500;                     // ms without a face before learning again
const LONGEST = 12000;                   // nobody exhales this long: it is their resting face

/** Reduce landmarks and expression scores to the few numbers that matter. */
export function readMouth(points, shapes, aspect) {
  const span = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
  return {
    // Against the distance between the outer eye corners, so neither distance
    // from the camera nor a turned head changes it much.
    width: span(61, 291) / Math.max(1e-6, span(33, 263)),
    pucker: Math.max(shapes.mouthPucker ?? 0, shapes.mouthFunnel ?? 0),
    jaw: shapes.jawOpen ?? 0,
    smile: ((shapes.mouthSmileLeft ?? 0) + (shapes.mouthSmileRight ?? 0)) / 2,
  };
}

export class BlowDetector {
  constructor() { this.sensitivity = 0.5; this.calibrate(); }

  /** Learn the resting face again. anyShape: accept it even if it looks like a blow. */
  calibrate(anyShape = false) {
    this.calibrating = true; this.anyShape = anyShape;
    this.samples = []; this.learned = 0; this.rest = null;
    this.last = null; this.shape = ''; this.held = 0; this.lasted = 0;
    this.level = 0; this.active = false; this.strength = 0;
  }

  get calibrationProgress() { return this.calibrating ? clamp01(this.learned / LEARN) : 1; }
  get threshold() { return 0.66 - 0.44 * this.sensitivity; }
  get seesFace() { return this.last !== null; }

  /** Call for each checked frame. mouth comes from readMouth(), or null without a face. */
  update(mouth, time) {
    if (!mouth) {
      if (this.last === null) return;
      const gone = time - this.last;
      if (gone > 400) { this.active = false; this.held = 0; this.level = 0; } // a brief miss is fine
      if (gone > FORGET) this.calibrate(); // perhaps someone else next
      return;
    }
    const dt = this.last === null ? 0 : Math.min(250, time - this.last);
    this.last = time;
    if (this.calibrating) return this.#learn(mouth, dt);

    const { rest } = this;
    const narrow = 1 - mouth.width / rest.width;
    const pursed = 0.55 * ramp(mouth.pucker - rest.pucker, 0.08, 0.55) + 0.45 * ramp(narrow, 0.05, 0.32);
    const open = ramp(mouth.jaw - rest.jaw, 0.12, 0.5)
      * (1 - ramp(mouth.smile, 0.25, 0.55))   // laughing
      * (1 - ramp(-narrow, 0.06, 0.24));      // shouting or yawning wide
    this.level = Math.max(pursed, open);
    const shape = pursed >= open ? 'pursed' : 'open';

    const on = this.threshold, off = on * 0.6;
    if (this.active) {
      this.lasted += dt;
      if (this.level < off) { this.active = false; this.held = 0; }
      else if (this.lasted > LONGEST) return this.calibrate(true);
    } else if (this.level > on) {
      this.held = shape === this.shape ? this.held + dt : 0;
      if (this.held >= HOLD[shape]) { this.active = true; this.lasted = 0; }
    } else {
      this.held = 0;
      if (this.level < off * 0.6) { // relaxed: follow slow changes such as a turned head
        // Quicker towards a more relaxed mouth than away from it.
        const follow = (key, relaxed) => { rest[key] += (mouth[key] - rest[key]) * (1 - Math.exp(-dt / (relaxed ? 1500 : 8000))); };
        follow('width', mouth.width > rest.width); follow('pucker', mouth.pucker < rest.pucker); follow('jaw', mouth.jaw < rest.jaw);
      }
    }
    this.shape = shape;
  }

  #learn(mouth, dt) {
    this.samples.push(mouth);
    this.learned += dt;
    if (this.learned < LEARN || this.samples.length < 5) return;
    const middle = (key) => median(this.samples.map((s) => s[key]));
    // Limits, in case someone was already blowing while it learned.
    this.rest = this.anyShape ? { width: middle('width'), pucker: middle('pucker'), jaw: middle('jaw') } : { width: Math.max(0.46, middle('width')), pucker: Math.min(0.3, middle('pucker')), jaw: Math.min(0.15, middle('jaw')) };
    this.calibrating = false;
    this.samples = [];
  }

  /** Call once per animation frame; eases strength (0..1) between checks. */
  step(dt) {
    const target = this.active ? 0.4 + 0.6 * ramp(this.level, this.threshold * 0.6, 0.9) : 0;
    this.strength += (target - this.strength) * (1 - Math.exp(-Math.min(dt, 100) / (target > this.strength ? 110 : 150)));
    if (!this.active && this.strength < 0.01) this.strength = 0;
    return this;
  }
}
