// Decides how much picture work the laptop can afford. When frames or hand
// tracking run late it steps down, and it steps back up when there is clearly room.
// No browser APIs, so it can be unit-tested.

/**
 * pixels: fog resolution, used only when the level is chosen by hand. reflect: camera pictures per new reflection. paint: least ms
 * between fog paints while nobody draws. run: the same while drops run down.
 * face: ms between looks at the face.
 */
export const LEVELS = [
  { pixels: 1440 * 900, reflect: 3, paint: 25, run: 28, face: 80 },
  { pixels: 800_000, reflect: 4, paint: 40, run: 33, face: 110 },
  { pixels: 480_000, reflect: 5, paint: 60, run: 36, face: 150 },
  { pixels: 300_000, reflect: 6, paint: 80, run: 40, face: 200 },
];

const LATE = 26;       // ms per page frame that is too slow
const LATE_HANDS = 70; // ms to find a hand that is too slow
const ROOM = 0.6;      // load below which a better picture may fit
const CALM = 10;       // good reports in a row before trying one

export class Quality {
  constructor() { this.level = 0; this.good = 0; this.first = 0; this.tooMuch = new Set(); this.settled = false; }

  /** Average ms per page frame and per hand search (0 if unknown). True when the level changed. */
  report(frame, hands = 0) {
    const load = Math.max(frame / LATE, hands / LATE_HANDS), before = this.level;
    if (load > 1) {
      this.good = 0;
      if (this.settled) return false;
      if (!this.level) this.first = load;
      if (this.level < LEVELS.length - 1) { this.tooMuch.add(this.level); this.level++; }
      else {
        // Browsers saving battery run at 30 frames a second whatever we do. If
        // less work made no difference, go back to more.
        this.settled = true;
        if (load > this.first * 0.9) this.level = 1;
      }
    } else if (load < ROOM && this.level && !this.settled) {
      if (++this.good >= CALM) {
        this.good = 0;
        if (!this.tooMuch.has(this.level - 1) || !this.retried) { this.retried = this.tooMuch.has(this.level - 1); this.level--; }
      }
    } else this.good = 0;
    return this.level !== before;
  }
}
