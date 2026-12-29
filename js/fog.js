// The glass. Two masks decide how opaque the fog is at each point:
//   density - a coarse floating-point grid that breath adds to
//   wiped   - a full-resolution canvas where fingers have cleared the glass
// The visible layer is a blurred reflection x density x (1 - wiped). It sits
// over the live <video>, so clearing fog uncovers the real, sharp feed.

const GRID_W = 192;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const canvas = (w, h, options) => {
  const el = document.createElement('canvas');
  el.width = w; el.height = h;
  return el.getContext('2d', options);
};

/** Smooth value noise in 0..1. */
function valueNoise(w, h, cell, random) {
  const cols = Math.ceil(w / cell) + 2;
  const rows = Math.ceil(h / cell) + 2;
  const lattice = Float32Array.from({ length: cols * rows }, random);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = y / cell, y0 = gy | 0, fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < w; x++) {
      const gx = x / cell, x0 = gx | 0, fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
      const i = y0 * cols + x0;
      const top = lattice[i] + (lattice[i + 1] - lattice[i]) * sx;
      const low = lattice[i + cols] + (lattice[i + cols + 1] - lattice[i + cols]) * sx;
      out[y * w + x] = top + (low - top) * sy;
    }
  }
  return out;
}

export class FogGlass {
  constructor(element, { maxPixels = 1440 * 900 } = {}) {
    this.element = element;
    this.ctx = element.getContext('2d');
    this.maxPixels = maxPixels;
    this.intensity = 0.85;
    this.cssWidth = 0; this.cssHeight = 0; this.scale = 1;
    this.dirty = true;
    this.blank = true;
    this.hasReflection = false;
    this.fade = null;
    this.drawWater = null; // (ctx, scale, small sharp scene, its version) paints beads over the fog

    // Reflection blur chain, small to large.
    this.blurA = canvas(1, 1); this.blurB = canvas(1, 1);
    this.up1 = canvas(1, 1); this.up2 = canvas(1, 1);
    this.lens = canvas(1, 1); // the same picture before blurring, seen through water

    this.grain = this.#makeGrain();
    this.speckle = this.#makeSpeckle();
    this.wiped = canvas(1, 1);
    this.brush = this.#makeBrush();
  }

  setIntensity(value) { this.intensity = value; this.dirty = true; }

  // ---- setup ---------------------------------------------------------------

  resize(cssWidth, cssHeight, dpr = 1) {
    const budget = Math.sqrt(this.maxPixels / (cssWidth * cssHeight));
    const scale = Math.min(dpr, budget);
    const w = Math.max(1, Math.round(cssWidth * scale));
    const h = Math.max(1, Math.round(cssHeight * scale));
    if (w === this.element.width && h === this.element.height && this.density) return;

    // Keep existing fog and drawings centred, scaled the way the video is.
    const old = this.density && {
      density: this.density, water: this.water, gw: this.gridW, gh: this.gridH, wiped: this.wiped.canvas,
      cw: this.element.width, ch: this.element.height,
    };
    this.cssWidth = cssWidth; this.cssHeight = cssHeight; this.scale = scale;
    this.element.width = w; this.element.height = h;
    this.grainPattern = this.ctx.createPattern(this.grain, 'repeat');
    this.specklePattern = this.ctx.createPattern(this.speckle, 'repeat');

    this.gridW = GRID_W;
    this.gridH = Math.max(8, Math.round((GRID_W * h) / w));
    this.density = new Float32Array(this.gridW * this.gridH);
    this.water = new Float32Array(this.gridW * this.gridH); // share of the fog's water not yet wiped up
    this.heal = new Float32Array(this.gridW * this.gridH);
    this.healing = false;
    if (this.fade) this.fade.fresh = null;
    this.densityMask = canvas(this.gridW, this.gridH);
    this.densityImage = this.densityMask.createImageData(this.gridW, this.gridH);
    this.healMask = canvas(this.gridW, this.gridH);
    this.healImage = this.healMask.createImageData(this.gridW, this.gridH);

    // Two octaves make breath edges uneven and the haze slightly patchy.
    const coarse = valueNoise(this.gridW, this.gridH, 26, Math.random);
    const fine = valueNoise(this.gridW, this.gridH, 7, Math.random);
    this.noise = coarse.map((v, i) => v * 0.68 + fine[i] * 0.32);

    this.wiped = canvas(w, h);
    if (old) this.#carryOver(old, w, h);

    const small = 72, tall = Math.max(8, Math.round((small * h) / w));
    for (const [ctx, k] of [[this.blurA, 1], [this.blurB, 1], [this.up1, 2], [this.up2, 5], [this.lens, 5]]) {
      ctx.canvas.width = small * k; ctx.canvas.height = tall * k;
    }
    this.densityDirty = true;
    this.dirty = true;
    this.hasReflection = false;
  }

  #carryOver(old, w, h) {
    const k = Math.max(w / old.cw, h / old.ch);
    const dw = old.cw * k, dh = old.ch * k;
    this.wiped.drawImage(old.wiped, (w - dw) / 2, (h - dh) / 2, dw, dh);
    for (let y = 0; y < this.gridH; y++) {
      const v = (((y + 0.5) / this.gridH) * h - (h - dh) / 2) / dh;
      const oy = clamp(Math.floor(v * old.gh), 0, old.gh - 1);
      for (let x = 0; x < this.gridW; x++) {
        const u = (((x + 0.5) / this.gridW) * w - (w - dw) / 2) / dw;
        const ox = clamp(Math.floor(u * old.gw), 0, old.gw - 1);
        this.density[y * this.gridW + x] = old.density[oy * old.gw + ox];
        this.water[y * this.gridW + x] = old.water[oy * old.gw + ox];
      }
    }
  }

  /** Fine tonal grain; also dithers the soft gradients so they do not band. */
  #makeGrain() {
    const size = 256, ctx = canvas(size, size), img = ctx.createImageData(size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const light = Math.random() > 0.5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = light ? 255 : 60;
      img.data[i + 3] = Math.random() * 17;
    }
    ctx.putImageData(img, 0, 0);
    return ctx.canvas;
  }

  /** Tiny beads of water that let a little of the sharp view through. */
  #makeSpeckle() {
    const size = 512, ctx = canvas(size, size);
    for (let i = 0; i < 9000; i++) {
      const r = 0.3 + Math.random() ** 6 * 0.9;
      ctx.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.13})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return ctx.canvas;
  }

  #makeBrush() {
    const size = 128, ctx = canvas(size, size);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.72, 'rgba(0,0,0,.95)');
    g.addColorStop(0.88, 'rgba(0,0,0,.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return ctx.canvas;
  }

  // ---- changing the glass ----------------------------------------------------

  /**
   * Deposit condensation. Position and radius are CSS pixels; amount is 0..1.
   * Breath also re-fogs places that had been wiped.
   */
  breathe(x, y, radius, amount) {
    const fresh = this.fade && (this.fade.fresh ??= new Float32Array(this.density.length));
    const cell = this.cssWidth / this.gridW;
    const cx = x / cell, cy = y / cell, r = radius / cell;
    const reach = r * 1.35;
    const x0 = clamp(Math.floor(cx - reach), 0, this.gridW), x1 = clamp(Math.ceil(cx + reach), 0, this.gridW);
    const y0 = clamp(Math.floor(cy - reach), 0, this.gridH), y1 = clamp(Math.ceil(cy + reach), 0, this.gridH);
    for (let j = y0; j < y1; j++) {
      for (let i = x0; i < x1; i++) {
        const n = j * this.gridW + i;
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / r + (this.noise[n] - 0.5) * 0.62;
        if (d >= 1) continue;
        const t = clamp((1 - d) / 0.75, 0, 1);
        const add = t * t * (3 - 2 * t) * amount;
        this.density[n] += (1 - this.density[n]) * add;
        this.water[n] += (1 - this.water[n]) * add;
        this.heal[n] = 1 - (1 - this.heal[n]) * (1 - add);
        if (fresh) fresh[n] = 1 - (1 - fresh[n]) * (1 - add);
      }
    }
    this.healing = true;
    this.densityDirty = true;
    this.dirty = true;
  }

  /** Cover the whole glass. */
  fill() {
    this.fade = null;
    this.density.fill(1);
    this.water.fill(1);
    this.wiped.clearRect(0, 0, this.wiped.canvas.width, this.wiped.canvas.height);
    this.heal.fill(0); this.healing = false;
    this.densityDirty = this.dirty = true;
  }

  /** Clear the whole glass. */
  clear() {
    this.fill();
    this.density.fill(0);
    this.water.fill(0);
  }

  /**
   * Let the fog evaporate and take every drawing with it. Breath that lands
   * meanwhile is new fog, so it stays.
   */
  evaporate(ms) {
    if (this.blank && !this.densityDirty) return this.clear();
    this.fade = { rate: 1 / ms, last: null, fresh: null };
    this.dirty = true;
  }

  #stepFade(now) {
    const { fade, density, noise } = this;
    fade.last ??= now;
    const loss = Math.min(now - fade.last, 100) * fade.rate;
    fade.last = now;
    let left = false;
    for (let i = 0; i < density.length; i++) {
      if (density[i] === 0) continue;
      const kept = fade.fresh ? fade.fresh[i] : 0;
      if (density[i] <= kept) continue;
      // Thin patches dry first, so the fog retreats unevenly.
      density[i] = Math.max(kept, density[i] - loss * (0.55 + noise[i] * 0.9));
      left = true;
    }
    if (!left) {
      if (fade.fresh) this.fade = null; else this.clear();
    }
    this.densityDirty = this.dirty = true;
  }

  /** Wipe one brush footprint. CSS pixels. */
  stamp(x, y, radius) {
    const s = this.scale, r = radius * s;
    this.wiped.drawImage(this.brush, x * s - r, y * s - r, r * 2, r * 2);
    this.dirty = true;
  }

  /**
   * Take the water out of the fog under one footprint. Returns the amount, as the
   * area in square CSS pixels that full fog would cover. Each patch gives once.
   */
  skim(x, y, radius) {
    const { gridW, gridH, water, density } = this;
    const cell = this.cssWidth / gridW, cx = x / cell, cy = y / cell, r = radius / cell;
    let sum = 0;
    const take = (i, j, share) => {
      if (i < 0 || j < 0 || i >= gridW || j >= gridH) return;
      const n = j * gridW + i, taken = water[n] * share;
      water[n] -= taken;
      sum += taken * density[n];
    };
    if (r < 1) take(Math.floor(cx), Math.floor(cy), Math.min(1, Math.PI * r * r));
    else {
      for (let j = Math.floor(cy - r); j <= cy + r; j++) {
        for (let i = Math.floor(cx - r); i <= cx + r; i++) {
          if (Math.hypot(i + 0.5 - cx, j + 0.5 - cy) <= r) take(i, j, 1);
        }
      }
    }
    return sum * cell * cell;
  }

  /** Fraction of fog left at a CSS-pixel position (for tests; slow). */
  fogAt(x, y) {
    const n = Math.floor((y / this.cssHeight) * this.gridH) * this.gridW + Math.floor((x / this.cssWidth) * this.gridW);
    const wiped = this.wiped.getImageData(x * this.scale, y * this.scale, 1, 1).data[3] / 255;
    return this.density[n] * (1 - wiped);
  }

  // ---- drawing ---------------------------------------------------------------

  /**
   * Refresh the blurred reflection from a video or canvas. Repeated resampling
   * at tiny sizes is far cheaper than a filter and works in Safari, whose
   * canvas has no reliable filter support.
   */
  reflect(source, sw, sh, mirrored) {
    if (this.blank && !this.densityDirty) { this.hasReflection = false; return; }
    const { blurA, blurB, up1, up2 } = this;
    const draw = (ctx, src, dx = 0, dy = 0) => ctx.drawImage(src, dx, dy, ctx.canvas.width, ctx.canvas.height);
    for (const ctx of [blurA, blurB, up1, up2]) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = ctx === up2 ? 'medium' : 'low'; }

    // Cover-crop the source exactly as the <video> element does.
    const aspect = this.cssWidth / this.cssHeight;
    const cw = Math.min(sw, sh * aspect), ch = Math.min(sh, sw / aspect);
    const w = up2.canvas.width, h = up2.canvas.height;
    up2.save();
    if (mirrored) { up2.translate(w, 0); up2.scale(-1, 1); }
    up2.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
    up2.restore();
    draw(this.lens, up2.canvas);
    draw(up1, up2.canvas);
    draw(blurA, up1.canvas);

    // Each pass averages five offset copies: weights 1, 1/2, 1/3 ... Offsets of
    // half a pixel blend neighbours too, so three passes do the work of four.
    let src = blurA, dst = blurB;
    for (const o of [1, 2.25, 3.75]) {
      dst.globalAlpha = 1; draw(dst, src.canvas);
      [[-o, -o], [o, -o], [-o, o], [o, o]].forEach(([dx, dy], i) => {
        dst.globalAlpha = 1 / (i + 2); draw(dst, src.canvas, dx, dy);
      });
      dst.globalAlpha = 1;
      [src, dst] = [dst, src];
    }
    draw(up1, src.canvas);
    draw(up2, up1.canvas);

    // Water scatters light: lift the shadows, with soft light from above.
    const haze = up2.createLinearGradient(0, 0, 0, h);
    const k = 0.3 + this.intensity * 0.34;
    haze.addColorStop(0, `rgba(232,238,240,${k + 0.06})`);
    haze.addColorStop(0.55, `rgba(210,219,222,${k})`);
    haze.addColorStop(1, `rgba(186,197,201,${k})`);
    up2.fillStyle = haze;
    up2.fillRect(0, 0, w, h);
    this.hasReflection = true;
    this.reflections = (this.reflections ?? 0) + 1;
    this.dirty = true;
  }

  #uploadDensity() {
    const { density, noise, densityImage } = this;
    let max = 0;
    for (let i = 0; i < density.length; i++) {
      const d = density[i];
      if (d > max) max = d;
      // Thin fog is patchier than thick fog.
      const a = d * (1 - (1 - d) * noise[i] * 0.55) * (0.975 + noise[i] * 0.025);
      densityImage.data[i * 4 + 3] = a * 255;
    }
    this.densityMask.putImageData(densityImage, 0, 0);
    this.foggy = max > 0.004;
    this.densityDirty = false;
  }

  #applyHealing() {
    const { heal, healImage, wiped } = this;
    for (let i = 0; i < heal.length; i++) healImage.data[i * 4 + 3] = heal[i] * 255;
    this.healMask.putImageData(healImage, 0, 0);
    wiped.globalCompositeOperation = 'destination-out';
    wiped.drawImage(this.healMask.canvas, 0, 0, wiped.canvas.width, wiped.canvas.height);
    wiped.globalCompositeOperation = 'source-over';
    heal.fill(0);
    this.healing = false;
  }

  render(now = performance.now()) {
    if (this.fade) this.#stepFade(now);
    // Batch healing: very small alpha steps would round to nothing in 8 bits.
    if (this.healing && now - (this.lastHeal ?? 0) > 50) {
      this.lastHeal = now;
      this.#applyHealing();
      this.dirty = true;
    }
    if (!this.dirty) return false;
    if (this.densityDirty) this.#uploadDensity();

    const { ctx } = this;
    const { width: w, height: h } = this.element;
    if (!this.foggy) {
      if (!this.blank) ctx.clearRect(0, 0, w, h);
      this.blank = true; this.dirty = false;
      return true;
    }
    this.blank = false;
    if (!this.hasReflection) return false; // stays dirty until the next reflect()

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.up2.canvas, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = this.grainPattern; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = this.specklePattern; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';
    // Opaque enough at normal settings that no sharp ghost shows through.
    ctx.globalAlpha = 1 - (1 - this.intensity) ** 2.2;
    ctx.drawImage(this.densityMask.canvas, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(this.wiped.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.drawWater?.(ctx, this.scale, this.lens.canvas, this.reflections);
    this.dirty = false;
    return true;
  }
}
