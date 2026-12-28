// Maps normalised camera coordinates to on-screen CSS pixels, matching a
// <video> shown with object-fit: cover and flipped horizontally.
export class View {
  constructor() {
    this.width = 1; this.height = 1;
    this.videoWidth = 16; this.videoHeight = 9;
  }

  setSize(width, height) { this.width = Math.max(1, width); this.height = Math.max(1, height); }
  setVideo(width, height) { this.videoWidth = width || 16; this.videoHeight = height || 9; }

  /** Displayed size and offset of the whole video, including cropped parts. */
  get cover() {
    const scale = Math.max(this.width / this.videoWidth, this.height / this.videoHeight);
    const w = this.videoWidth * scale;
    const h = this.videoHeight * scale;
    return { w, h, x: (this.width - w) / 2, y: (this.height - h) / 2 };
  }

  /** Landmark (0..1, unmirrored) -> mirrored CSS pixels. */
  toScreen(point) {
    const c = this.cover;
    return { x: c.x + (1 - point.x) * c.w, y: c.y + point.y * c.h };
  }
}
