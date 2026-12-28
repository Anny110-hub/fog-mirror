// Turns raw hand landmarks into steady pinch strokes. No DOM access, so it can
// be unit-tested with plain Node.

const THUMB_TIP = 4, INDEX_TIP = 8, WRIST = 0, INDEX_MCP = 5, INDEX_PIP = 6, MIDDLE_MCP = 9, PINKY_MCP = 17;

export const PINCH = {
  close: 0.30,      // start drawing below this thumb-index gap (fraction of palm size)
  open: 0.46,       // stop only above this one; the space between is the hysteresis band
  closeFrames: 2,   // readings in a row needed to start
  openFrames: 2,    // ... and to stop
  lostAfter: 180,   // ms without seeing the hand before its stroke ends
};

const distance = (a, b, aspect) =>
  Math.hypot((a.x - b.x) * aspect, a.y - b.y, ((a.z ?? 0) - (b.z ?? 0)) * aspect);

/** Thumb-to-index gap as a fraction of palm size, so distance to the camera does not matter. */
export function pinchRatio(points, aspect) {
  const palm = Math.max(
    distance(points[WRIST], points[MIDDLE_MCP], aspect),
    distance(points[INDEX_MCP], points[PINKY_MCP], aspect) * 1.25,
    1e-6,
  );
  return distance(points[THUMB_TIP], points[INDEX_TIP], aspect) / palm;
}

/** In a fist the index tip folds back towards the wrist; in a pinch it reaches out. */
export function indexReach(points, aspect) {
  return distance(points[INDEX_TIP], points[WRIST], aspect) / distance(points[INDEX_PIP], points[WRIST], aspect);
}

/** One Euro filter: steady when slow, responsive when fast. (Casiez et al., 2012) */
export class OneEuro {
  constructor({ minCutoff = 1.4, beta = 0.012, derivativeCutoff = 1 } = {}) {
    Object.assign(this, { minCutoff, beta, derivativeCutoff });
    this.value = null; this.slope = 0; this.time = 0;
  }

  filter(value, time) {
    if (this.value === null) { this.value = value; this.time = time; return value; }
    const dt = Math.max(1e-3, (time - this.time) / 1000);
    const alpha = (cutoff) => { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); };
    this.slope += alpha(this.derivativeCutoff) * ((value - this.value) / dt - this.slope);
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.slope)) * (value - this.value);
    this.time = time;
    return this.value;
  }
}

/**
 * Follows up to two hands. For each it reports { id, x, y, ratio, pinching, phase }
 * where phase is 'start' | 'move' | 'end' | 'hover'.
 */
export class HandTracker {
  constructor(settings = {}) {
    this.settings = { ...PINCH, ...settings };
    this.tracks = [];
    this.nextId = 1;
  }

  /** hands: [{ points }], toScreen: landmark -> CSS pixels, reach: largest jump in px. */
  update(hands, { time, aspect, toScreen, reach = Infinity }) {
    const events = [];
    const free = new Set(this.tracks);
    const seen = hands.map((hand) => ({ hand, wrist: toScreen(hand.points[WRIST]) }));

    // Pair each hand with its nearest track, closest pairs first: MediaPipe
    // may swap the order of its results between frames.
    const pairs = seen
      .flatMap((s) => this.tracks.map((t) => ({ s, t, d: Math.hypot(s.wrist.x - t.wrist.x, s.wrist.y - t.wrist.y) })))
      .filter((p) => p.d < reach)
      .sort((a, b) => a.d - b.d);
    const matched = new Map();
    for (const { s, t } of pairs) {
      if (matched.has(s) || !free.has(t)) continue;
      matched.set(s, t);
      free.delete(t);
    }

    for (const s of seen) {
      let track = matched.get(s);
      if (!track) {
        track = { id: this.nextId++, pinching: false, votes: 0, fx: new OneEuro(), fy: new OneEuro() };
        this.tracks.push(track);
      }
      track.wrist = s.wrist;
      track.seen = time;
      events.push(this.#step(track, s.hand.points, time, aspect, toScreen));
    }

    for (const track of free) {
      if (time - track.seen <= this.settings.lostAfter) continue;
      this.tracks.splice(this.tracks.indexOf(track), 1);
      if (track.pinching) events.push({ id: track.id, x: track.x, y: track.y, ratio: 1, pinching: false, phase: 'end' });
    }
    return events;
  }

  /** End every stroke, e.g. when the camera stops. */
  reset() {
    const events = this.tracks.filter((t) => t.pinching)
      .map((t) => ({ id: t.id, x: t.x, y: t.y, ratio: 1, pinching: false, phase: 'end' }));
    this.tracks = [];
    return events;
  }

  #step(track, points, time, aspect, toScreen) {
    const { close, open, closeFrames, openFrames } = this.settings;
    const ratio = pinchRatio(points, aspect);
    const wantsChange = track.pinching
      ? ratio > open
      : ratio < close && indexReach(points, aspect) > 0.92;
    track.votes = wantsChange ? track.votes + 1 : 0;

    const thumb = toScreen(points[THUMB_TIP]), index = toScreen(points[INDEX_TIP]);
    const x = track.fx.filter((thumb.x + index.x) / 2, time);
    const y = track.fy.filter((thumb.y + index.y) / 2, time);

    let phase = track.pinching ? 'move' : 'hover';
    if (track.votes >= (track.pinching ? openFrames : closeFrames)) {
      track.pinching = !track.pinching;
      track.votes = 0;
      phase = track.pinching ? 'start' : 'end';
    }
    // While the fingers are parting, hold the last point so the line has no tail.
    const parting = track.pinching && ratio > open;
    if (!parting && phase !== 'end') { track.x = x; track.y = y; }
    return { id: track.id, x: track.x, y: track.y, ratio, pinching: track.pinching, phase };
  }
}
