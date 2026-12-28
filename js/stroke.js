/**
 * Turns sparse pointer or landmark samples into one continuous wipe. Samples
 * are joined by quadratic curves through their midpoints and stamped at an
 * even spacing, so tracking at 30 Hz still leaves a smooth line.
 */
export class Stroke {
  constructor(stamp, lifted) {
    this.stamp = stamp; // (x, y, radius)
    this.lifted = lifted; // called when a stroke ends
    this.last = null; this.mid = null; this.carry = 0;
  }

  get active() { return this.last !== null; }

  begin(x, y, radius) {
    this.last = { x, y }; this.mid = { x, y }; this.carry = 0;
    this.stamp(x, y, radius);
  }

  move(x, y, radius) {
    if (!this.last) return this.begin(x, y, radius);
    if (Math.hypot(x - this.last.x, y - this.last.y) < 0.75) return;
    const mid = { x: (this.last.x + x) / 2, y: (this.last.y + y) / 2 };
    this.#curve(this.mid, this.last, mid, radius);
    this.mid = mid;
    this.last = { x, y };
  }

  end(radius) {
    if (!this.last) return;
    this.#curve(this.mid, this.last, this.last, radius);
    this.cancel();
    this.lifted?.();
  }

  cancel() { this.last = this.mid = null; }

  #curve(a, control, b, radius) {
    const spacing = Math.max(1, radius * 0.14);
    const length = Math.hypot(control.x - a.x, control.y - a.y) + Math.hypot(b.x - control.x, b.y - control.y);
    const steps = Math.max(1, Math.ceil(length / 2));
    let px = a.x, py = a.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const x = u * u * a.x + 2 * u * t * control.x + t * t * b.x;
      const y = u * u * a.y + 2 * u * t * control.y + t * t * b.y;
      const segment = Math.hypot(x - px, y - py);
      let at = spacing - this.carry;
      while (at <= segment) {
        const k = at / segment;
        this.stamp(px + (x - px) * k, py + (y - py) * k, radius);
        at += spacing;
      }
      this.carry = segment - (at - spacing);
      px = x; py = y;
    }
  }
}
