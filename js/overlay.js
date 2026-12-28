// Pointers for tracked hands, plus the optional landmark overlays.
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

export class Overlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.showHands = false; this.showFace = false;
    this.empty = true;
  }

  resize(width, height, dpr) {
    this.scale = Math.min(dpr, 2);
    this.canvas.width = Math.round(width * this.scale);
    this.canvas.height = Math.round(height * this.scale);
    this.empty = true;
  }

  render({ pointers, hands, face, mouth, view, brush }) {
    const draw = pointers.length || (this.showHands && hands.length) || (this.showFace && face);
    if (!draw && this.empty) return;
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.empty = !draw;
    if (!draw) return;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';

    if (this.showFace && face) this.#face(face, mouth, view);
    if (this.showHands) for (const hand of hands) this.#hand(hand.points, view);

    for (const p of pointers) {
      // The ring closes on the brush size as the fingers close.
      const gap = Math.min(1, Math.max(0, (p.ratio - 0.3) / 0.7));
      const r = p.pinching ? brush : brush + 6 + gap * 22;
      this.#ring(p.x, p.y, r, p.pinching ? 0.95 : 0.75 - gap * 0.35, p.pinching ? 2.5 : 1.5);
      if (this.showHands) this.#label(p.x + r + 8, p.y, `gap ${p.ratio.toFixed(2)}${p.pinching ? '  drawing' : ''}`);
    }
  }

  #ring(x, y, r, alpha, width) {
    const { ctx } = this;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(8,20,20,${alpha * 0.45})`; ctx.lineWidth = width + 2; ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`; ctx.lineWidth = width; ctx.stroke();
  }

  #label(x, y, text) {
    const { ctx } = this;
    ctx.font = '600 13px ui-monospace, Menlo, monospace';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,20,20,.7)'; ctx.strokeText(text, x, y + 4);
    ctx.fillStyle = '#fff'; ctx.fillText(text, x, y + 4);
  }

  #lines(points, chains, view, close) {
    const { ctx } = this;
    ctx.beginPath();
    for (const chain of chains) {
      chain.forEach((n, i) => { const p = view.toScreen(points[n]); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      if (close) ctx.closePath();
    }
    ctx.stroke();
  }

  #dots(points, view, r) {
    const { ctx } = this;
    ctx.beginPath();
    for (const point of points) { const p = view.toScreen(point); ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); }
    ctx.fill();
  }

  #hand(points, view) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2;
    this.#lines(points, BONES, view);
    ctx.fillStyle = '#ff8a6b';
    this.#dots(points, view, 4);
  }

  #face(points, mouth, view) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    this.#dots(points, view, 1.1);
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5;
    this.#lines(points, [FACE_OVAL], view, true);
    ctx.strokeStyle = '#ff8a6b'; ctx.lineWidth = 2.5;
    this.#lines(points, [LIPS], view, true);
    if (mouth) this.#ring(mouth.x, mouth.y, 5, 1, 2);
  }
}
