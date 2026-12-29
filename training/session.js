// What to record, and how it is stored. No browser APIs, so it can be tested.
//
// Labels: a face step is 'blow' or 'none'; a hand step is 'pinch' or 'none'. The
// 'none' steps are chosen to look like the real thing: talking, laughing, almost
// pinching. Those are where simple rules go wrong.

const face = (id, label, seconds, title, detail) => ({ id, group: 'face', label, seconds, title, detail });
const hand = (id, label, seconds, title, detail) => ({ id, group: 'hand', label, seconds, title, detail });

export const STEPS = [
  face('rest', 'none', 5, 'Relax your face', 'Mouth closed, looking at the screen.'),
  face('blow-soft', 'blow', 4, 'Blow gently', 'Purse your lips as if cooling soup. Keep going.'),
  face('talk', 'none', 7, 'Count aloud from one', 'Talk normally and keep counting.'),
  face('blow-strong', 'blow', 4, 'Blow hard', 'As if blowing out candles. Keep going.'),
  face('smile', 'none', 3, 'Smile', 'A normal smile.'),
  face('haaa', 'blow', 4, 'Breathe out “haaa”', 'Mouth open, as if fogging a real mirror.'),
  face('laugh', 'none', 4, 'Laugh', 'Mouth open. Pretending is fine.'),
  face('oo-ee', 'none', 5, 'Say “oo-ee-oo-ee”', 'Keep repeating it at talking speed.'),
  face('press', 'none', 3, 'Press your lips together', 'Mouth closed tightly.'),
  face('turn', 'none', 6, 'Turn your head slowly', 'Left, then right, with a relaxed mouth.'),
  face('blow-turned', 'blow', 5, 'Blow while turning your head', 'A little left, then a little right.'),
  face('rest-far', 'none', 4, 'Lean back and relax', 'Move further from the camera.'),
  face('blow-far', 'blow', 4, 'Blow from there', 'Stay leaning back.'),
  face('haaa-far', 'blow', 4, 'Breathe out “haaa” from there', 'Stay leaning back.'),

  hand('open', 'none', 5, 'Show one open hand', 'Move it around slowly.'),
  hand('pinch-draw', 'pinch', 6, 'Pinch and draw circles', 'Thumb and index fingertips touching all the time.'),
  hand('almost', 'none', 5, 'Almost pinch', 'Keep a finger-wide gap. Do not touch.'),
  hand('pinch-write', 'pinch', 6, 'Pinch and write small letters', 'Keep the fingertips touching.'),
  hand('fist', 'none', 4, 'Make a fist', 'Move it around slowly.'),
  hand('pinch-side', 'pinch', 5, 'Pinch and turn your wrist', 'Fingertips touching, seen from different sides.'),
  hand('point', 'none', 4, 'Point with your index finger', 'Move it around slowly.'),
  hand('relaxed', 'none', 4, 'Let your hand hang loosely', 'Fingers slightly curled, held in view.'),
  hand('other-pinch', 'pinch', 5, 'Other hand: pinch and draw', 'Fingertips touching all the time.'),
  hand('other-open', 'none', 4, 'Other hand: open', 'Move it around slowly.'),
  hand('pinch-far', 'pinch', 5, 'Lean back, pinch and draw', 'Fingertips touching all the time.'),
  hand('open-far', 'none', 4, 'Stay back, open hand', 'Move it around slowly.'),
];

export const PREPARE = 3; // seconds to read each step and take up the pose

/**
 * Only the points around the mouth plus a few for scale and direction are kept,
 * not the full face mesh: enough to learn a mouth shape, less to know a person by.
 */
export const FACE_POINTS = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,  // outer lips
  78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191,  // inner lips
  33, 263, 1, 10, 152, 234, 454,                                                              // eyes, nose, outline
];

const round = (v) => Math.round((v ?? 0) * 1e5) / 1e5;
const flat = (points) => points.flatMap((p) => [round(p.x), round(p.y), round(p.z)]);

/** A participant code, so that nobody has to give a name. */
export function newCode(random = Math.random) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 5 }, () => letters[Math.floor(random() * letters.length)]).join('');
}

/** Keeps codes safe for file names. */
export const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

export class Recording {
  constructor(details) { this.details = details; this.takes = new Map(); this.current = null; }

  /** Start or restart a step. A redo replaces the earlier take. */
  begin(step, time) {
    this.current = { id: step.id, group: step.group, label: step.label, started: time, checked: 0, samples: [] };
  }

  addFace(result) {
    const take = this.#accept('face', result.time);
    if (!take) return;
    take.checked++;
    if (!result.face) return;
    const { points, shapes } = result.face;
    take.samples.push({
      t: Math.round(result.time - take.started),
      points: flat(FACE_POINTS.map((i) => points[i])),
      shapes: Object.fromEntries(Object.entries(shapes).map(([name, score]) => [name, round(score)])),
    });
  }

  addHands(result) {
    const take = this.#accept('hand', result.time);
    if (!take) return;
    take.checked++;
    // Two hands in view would leave it unclear which one the label is about.
    if (result.hands.length !== 1) return;
    const [{ points, side }] = result.hands;
    take.samples.push({ t: Math.round(result.time - take.started), side, points: flat(points) });
  }

  // A result can arrive after its step began although its picture is older.
  #accept(group, time) { return this.current?.group === group && time >= this.current.started ? this.current : null; }

  /** Close the step. Returns whether enough was seen to be useful. */
  finish() {
    const take = this.current;
    this.current = null;
    const seen = take.checked ? take.samples.length / take.checked : 0;
    const good = take.samples.length >= 8 && seen >= 0.7;
    if (good) this.takes.set(take.id, take);
    return { good, seen, count: take.samples.length };
  }

  cancel() { this.current = null; }

  get done() { return this.takes.size; }

  summary() {
    const out = { blow: 0, notBlow: 0, pinch: 0, notPinch: 0 };
    for (const t of this.takes.values()) {
      const key = t.group === 'face' ? (t.label === 'blow' ? 'blow' : 'notBlow') : t.label === 'pinch' ? 'pinch' : 'notPinch';
      out[key] += t.samples.length;
    }
    return out;
  }

  toJSON() {
    return {
      format: 'fog-mirror-recording', version: 1, ...this.details, facePoints: FACE_POINTS,
      steps: STEPS.filter((s) => this.takes.has(s.id)).map((s) => {
        const { id, group, label, checked, samples } = this.takes.get(s.id);
        return { id, group, label, checked, samples };
      }),
    };
  }
}
