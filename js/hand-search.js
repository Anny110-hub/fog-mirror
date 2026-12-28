// Decides which hand model to run. A model set to find two hands searches the
// whole picture on every frame while it sees fewer than two, which doubles its
// time in the usual case of one hand. So follow one hand with a one-hand model,
// and only look for a second hand now and then. No browser APIs.

const LOOK = 900;           // ms between looks for a second hand
const LOOK_DRAWING = 3000;  // ... while drawing, when a pause would show
const PATIENCE = 3;         // frames without the second hand before giving up on it

export class HandSearch {
  /** one and two: (image, time) => array of hands. two may be added later. */
  constructor(one, two = null) { this.one = one; this.two = two; this.both = false; this.misses = 0; this.looked = -Infinity; }

  detect(image, time, drawing = false) {
    if (this.both) {
      const hands = this.two(image, time);
      this.misses = hands.length < 2 ? this.misses + 1 : 0;
      if (this.misses >= PATIENCE) { this.both = false; this.looked = time; }
      return hands;
    }
    const hands = this.one(image, time);
    if (!this.two || !hands.length || time - this.looked < (drawing ? LOOK_DRAWING : LOOK)) return hands;
    this.looked = time;
    const pair = this.two(image, time);
    if (pair.length < 2) return hands;
    this.both = true; this.misses = 0;
    return pair;
  }
}
