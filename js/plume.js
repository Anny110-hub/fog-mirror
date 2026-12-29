/** One exhalation: starts at the mouth and spreads over the glass while it lasts. */
export class Plume {
  constructor(deposit) {
    this.deposit = deposit; // (x, y, radius, amount)
    this.radius = 0; this.idle = Infinity; this.x = 0; this.y = 0;
  }

  /**
   * strength 0..1, position and mouthWidth in CSS px, limit = largest radius.
   */
  step(dt, strength, x, y, mouthWidth, limit) {
    const s = Math.min(dt, 100) / 1000;
    if (strength <= 0.02) { this.idle += s; return; }
    if (this.idle > 0.35) { // a new breath, not a flutter in the last one
      this.radius = mouthWidth * 0.8;
      this.x = x; this.y = y;
    }
    this.idle = 0;
    const follow = 1 - Math.exp(-s / 0.12);
    this.x += (x - this.x) * follow;
    this.y += (y - this.y) * follow;
    // Someone further away has a smaller mouth on screen, but still fogs a good part.
    const largest = Math.min(limit, Math.max(mouthWidth * 11, limit * 0.55));
    this.radius += Math.max(0, largest - this.radius) * (1 - Math.exp(-s * strength * 1.4));
    this.deposit(this.x, this.y, this.radius, 1 - Math.exp(-s * strength * 3.4));
  }
}
