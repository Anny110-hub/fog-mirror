const LONG_SIDE = 640; // the models work on 192-256 px crops; more is wasted copying

/** Feeds camera frames to the landmarkers, one at a time, dropping any extra. */
export class Tracker {
  constructor({ delegate = 'GPU' } = {}) {
    this.delegate = delegate;
    this.ready = false;
    this.busy = false;
    this.sentAt = 0;
    this.recent = [];
    this.stats = { ms: 0, count: 0, delegate: '', thread: '' };
    this.onresult = null; // ({ hands, face? }) face is undefined when not checked
    this.faceEvery = 3;
    this.onerror = null;
  }

  async load() {
    try {
      await this.#loadWorker();
      this.stats.thread = 'worker';
    } catch (error) {
      console.warn('Tracking worker unavailable, using the main thread:', error.message);
      this.worker?.terminate();
      this.worker = null;
      const { createLandmarkers } = await import('./tracker-core.js');
      this.local = await createLandmarkers({ delegate: this.delegate, useModule: false });
      this.stats.delegate = this.local.delegate;
      this.stats.thread = 'main';
    }
    this.ready = true;
  }

  #loadWorker() {
    return new Promise((resolve, reject) => {
      if (typeof OffscreenCanvas === 'undefined') return reject(new Error('OffscreenCanvas is missing'));
      this.worker = new Worker(new URL('./tracker-worker.js', import.meta.url), { type: 'module' });
      const fail = (message) => {
        if (this.ready) { this.busy = false; this.ready = false; this.onerror?.(new Error(message)); }
        reject(new Error(message));
      };
      this.worker.onerror = (event) => { event.preventDefault?.(); fail(event.message || 'worker failed to start'); };
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'ready') { this.stats.delegate = data.delegate; resolve(); }
        else if (data.type === 'failed') fail(data.message);
        else this.#finish(data);
      };
      this.worker.postMessage({ type: 'load', options: { delegate: this.delegate, useModule: true } });
    });
  }

  /**
   * Some machines only emulate a GPU, which is far slower than the CPU path.
   * If the GPU stalls or stays slow after warming up, start again on the CPU.
   */
  async #fallBackToCpu() {
    this.ready = false;
    this.worker.terminate();
    this.delegate = 'CPU';
    this.stats = { ...this.stats, ms: 0, count: 0 };
    this.recent = [];
    this.busy = false;
    try { await this.load(); } catch (error) { this.onerror?.(error); }
  }

  /** Call for each new camera frame. Returns at once. */
  async submit(video, time) {
    if (!this.ready) return;
    if (this.busy) {
      if (this.worker && this.delegate === 'GPU' && performance.now() - this.sentAt > 6000) this.#fallBackToCpu();
      return;
    }
    this.busy = true;
    this.sentAt = performance.now();
    const withFace = this.stats.count % this.faceEvery === 0;
    try {
      if (this.local) return this.#finish(this.local.detect(video, time, withFace));
      const k = Math.min(1, LONG_SIDE / Math.max(video.videoWidth, video.videoHeight));
      const image = await createImageBitmap(video, {
        resizeWidth: Math.round(video.videoWidth * k),
        resizeHeight: Math.round(video.videoHeight * k),
        resizeQuality: 'low',
      }).catch(() => createImageBitmap(video));
      this.worker.postMessage({ type: 'frame', image, time, withFace }, [image]);
    } catch {
      this.busy = false; // the camera went away mid-frame; try the next one
    }
  }

  #finish(result) {
    this.busy = false;
    this.stats.count++;
    if (result.error) { this.stats.error = result.error; return; }
    this.stats.ms += (result.ms - this.stats.ms) * (this.stats.ms ? 0.1 : 1);
    this.onresult?.(result);
    if (this.worker && this.delegate === 'GPU' && this.stats.count <= 10) {
      this.recent.push(result.ms);
      if (this.stats.count === 10 && Math.min(...this.recent.slice(-5)) > 150) this.#fallBackToCpu();
    }
  }
}
