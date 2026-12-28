// The picture behind the glass before the camera starts, and the title that is
// written on it with a fingertip.

export function paintScene(canvas, width, height) {
  const ctx = canvas.getContext('2d');
  const w = (canvas.width = Math.round(Math.min(width, 1600)));
  const h = (canvas.height = Math.round((w * height) / width));
  const wall = ctx.createLinearGradient(0, 0, w * 0.3, h);
  wall.addColorStop(0, '#0f5a57'); wall.addColorStop(1, '#0a3036');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);

  // Glazed tiles
  const tile = Math.max(44, w / 22);
  for (let row = 0, y = 0; y < h; row++, y += tile / 2) {
    for (let x = (row % 2) * -tile * 0.5; x < w; x += tile) {
      const shade = Math.sin(x * 12.9 + y * 78.2) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(${40 + shade * 60},${150 + shade * 60},${140 + shade * 40},${0.10 + shade * 0.2})`;
      ctx.fillRect(x + 1.5, y + 1.5, tile - 3, tile / 2 - 3);
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      ctx.fillRect(x + 1.5, y + 1.5, tile - 3, 2);
    }
  }
  // Towel on a rail, bottom right
  const tx = w * 0.72, tw = w * 0.2, ty = h * 0.5;
  ctx.fillStyle = '#d9a441'; ctx.fillRect(w * 0.67, ty - 8, w * 0.3, 7);
  const cloth = ctx.createLinearGradient(tx, 0, tx + tw, 0);
  cloth.addColorStop(0, '#c4452f'); cloth.addColorStop(0.5, '#ec6a4c'); cloth.addColorStop(1, '#a93524');
  ctx.fillStyle = cloth; ctx.fillRect(tx, ty - 10, tw, h);
  ctx.fillStyle = 'rgba(255,236,214,.85)';
  ctx.fillRect(tx, ty + h * 0.3, tw, 8); ctx.fillRect(tx, ty + h * 0.32, tw, 3);
  // Lamps along the top
  for (let i = 0; i < 5; i++) {
    const x = w * (0.14 + i * 0.18), y = h * 0.07, r = w * 0.022;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 7);
    glow.addColorStop(0, 'rgba(255,226,170,.75)'); glow.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = glow; ctx.fillRect(x - r * 7, y - r * 7, r * 14, r * 14);
    ctx.fillStyle = '#fff3d8'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
}

// Single-line letters: [advance, path], baseline at 0, x-height 40.
const LETTERS = {
  f: [40, 'M36 -62 C28 -76 12 -70 12 -48 L11 0', 'M-2 -36 L28 -38'],
  o: [54, 'M34 -35 C24 -44 4 -38 4 -19 C4 3 38 4 40 -18 C41 -30 33 -38 24 -39'],
  g: [58, 'M38 -34 C28 -44 4 -40 4 -19 C4 1 30 1 38 -16 L39 -38 L38 10 C36 31 10 30 5 16'],
  m: [72, 'M4 -38 L5 0', 'M5 -22 C10 -44 29 -44 29 -21 L29 0', 'M29 -21 C35 -44 55 -44 55 -20 L56 0'],
  i: [24, 'M5 -38 L6 0', 'M5 -57 L5.6 -57'],
  r: [38, 'M4 -38 L5 0', 'M5 -20 C9 -37 20 -43 31 -36'],
};

/** Sampled strokes for the title, in CSS pixels. */
export function titleStrokes(width, height) {
  const lines = width < 700 ? ['fog', 'mirror'] : ['fog mirror'];
  const measure = (line) => [...line].reduce((sum, c) => sum + (LETTERS[c]?.[0] ?? 34), 0);
  const scale = Math.min((width * 0.84) / Math.max(...lines.map(measure)), (height * 0.42) / (lines.length * 100), 2.6);
  const left = Math.max(28, width * 0.07);
  const strokes = [];
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  lines.forEach((line, row) => {
    let x = left + 4 * scale;
    const y = height * 0.2 + (62 + row * 96) * scale;
    for (const c of line) {
      const [advance, ...paths] = LETTERS[c] ?? [34];
      for (const d of paths) {
        path.setAttribute('d', d);
        const length = path.getTotalLength(), count = Math.max(2, Math.ceil(length / 4));
        strokes.push(Array.from({ length: count + 1 }, (_, i) => {
          const p = path.getPointAtLength((length * i) / count);
          return { x: x + p.x * scale, y: y + p.y * scale };
        }));
      }
      x += advance * scale;
    }
  });
  return { strokes, radius: 5.2 * scale };
}

/** Writes the title over time. Returns a function that finishes it at once. */
export function writeTitle({ strokes, radius }, makeStroke, instant) {
  const queue = strokes.flatMap((points, s) => points.map((p, i) => ({ ...p, s, first: i === 0, last: i === points.length - 1 })));
  let next = 0, stopped = false;
  const stroke = makeStroke();
  const step = (count) => {
    for (; count > 0 && next < queue.length; count--, next++) {
      const p = queue[next];
      if (p.first) stroke.begin(p.x, p.y, radius); else stroke.move(p.x, p.y, radius);
      if (p.last) stroke.end(radius);
    }
  };
  const finish = () => { if (!stopped) { stopped = true; step(Infinity); } };
  if (instant) { finish(); return finish; }
  const perMs = queue.length / 2400;
  let last = performance.now();
  requestAnimationFrame(function tick(now) {
    if (stopped) return;
    step(Math.max(1, Math.round((now - last) * perMs)));
    last = now;
    if (next < queue.length) requestAnimationFrame(tick); else stopped = true;
  });
  return finish;
}
