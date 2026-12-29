const LONG_SIDE = 640; // the models work on 192-256 px crops; more is wasted copying
const IDLE = 100;      // ms between looks for a hand while none is in view
const STALLED = 10000; // ms without an answer before giving up on the GPU

/** One landmarker in its own worker. Works on one frame at a time. */
class Channel {
  constructor(kind, delegate) {
    this.kind = kind; this.delegate = delegate;
    this.ready = false; this.busy = false; this.sentAt = 0;
    this.onresult = this.onerror = null;
  }

  load() {
    return new Promise((resolve, reject) => {
      if (typeof OffscreenCanvas === 'undefined') return reject(new Error('OffscreenCanvas is missing'));
      this.worker = new Worker(new URL('./tracker-worker.js', import.meta.url), { type: 'module' });
      const fail = (message) => {
        const wasReady = this.ready;
        this.ready = this.busy = false;
        if (wasReady) this.onerror?.(new Error(message));
        reject(new Error(message));
      };
      this.worker.onerror = (event) => { event.preventDefault?.(); fail(event.message || 'worker failed to start'); };
      this.worker.onmessage = ({ data }) => {
        if (data.type === 'ready') { this.delegate = data.delegate; this.ready = true; resolve(); }
        else if (data.type === 'failed') fail(data.message);
        else { this.busy = false; if (data.type === 'result') this.onresult?.(data); }
      };
      this.worker.postMessage({ type: 'load', kind: this.kind, options: { delegate: this.delegate, useModule: true } });
    });
  }

  /** Load the two-hand model; no frames are taken meanwhile. */
  addSecond() { this.busy = true; this.sentAt = Infinity; this.worker.postMessage({ type: 'second' }); }

  close() { this.worker?.terminate(); this.ready = this.busy = false; }

  async send(video, options) {
    this.busy = true;
    this.sentAt = performance.now();
    const { worker } = this;
    try {
      const k = Math.min(1, LONG_SIDE / Math.max(video.videoWidth, video.videoHeight));
      const image = await createImageBitmap(video, {
        resizeWidth: Math.round(video.videoWidth * k),
        resizeHeight: Math.round(video.videoHeight * k),
        resizeQuality: 'low',
      }).catch(() => createImageBitmap(video));
      worker.postMessage({ type: 'frame', image, time: this.sentAt, options }, [image]);
    } catch {
      this.busy = false; // the camera went away mid-frame; try the next one
    }
  }
}

/**
 * Follows hands and face side by side. Hands run on the GPU and must be quick,
 * because lines follow them. The face runs on the CPU, so it never makes the
 * hands wait.
 */
export class Tracker {
  constructor({ delegate = 'GPU' } = {}) {
    this.delegate = delegate;
    this.ready = false;      // hands
    this.faceReady = false;
    this.faceEvery = 80;     // ms between looks at the face
    this.drawing = false;    // set by the page while a hand is pinching
    this.stats = { ms: 0, rate: 0, count: 0, delegate: '', thread: '' };
    this.recent = [];
    this.idle = true; this.waiting = null; this.lastFace = 0;
    this.onresult = null;    // ({ hands, time })
    this.onface = null;      // ({ face: { points, shapes } | null, time })
    this.onerror = this.onfaceerror = null;
  }

  /**
   * The face loads in about a second, but the GPU may need several to prepare
   * for the hands the first time. Face first, so blowing works meanwhile.
   */
  async load() {
    const faceError = await this.#loadFace();
    try {
      await this.#loadHands();
    } catch (error) {
      console.warn('Tracking worker unavailable, using the main thread:', error.message);
      this.hands?.close();
      const core = await import('./tracker-core.js');
      const hands = await core.createHands({ delegate: this.delegate, useModule: false });
      this.local = { hands, face: null, turn: 0 };
      this.stats.delegate = hands.delegate;
      this.stats.thread = 'main';
      this.ready = true;
      try {
        if (faceError) this.local.face = await core.createFace({ useModule: false });
        this.faceReady = true;
        await hands.addSecond();
      } catch (localError) { this.onfaceerror?.(localError); }
      return;
    }
    if (faceError) this.onfaceerror?.(faceError);
    this.loaded = true;
  }

  async #loadHands() {
    const hands = (this.hands = new Channel('hands', this.delegate));
    hands.onresult = (result) => this.#gotHands(result);
    hands.onerror = (error) => { this.ready = false; this.onerror?.(error); };
    await hands.load();
    this.stats.delegate = hands.delegate;
    this.stats.thread = 'worker';
    this.second = false;
    this.ready = true;
  }

  async #loadFace() {
    const face = (this.face = new Channel('face', 'CPU'));
    face.onresult = (result) => { if (!result.error) this.onface?.(result); };
    face.onerror = (error) => { this.faceReady = false; this.onfaceerror?.(error); };
    try { await face.load(); this.faceReady = true; return null; } catch (error) { face.close(); return error; }
  }

  /**
   * Some machines only emulate a GPU, which is far slower than the CPU path.
   * If the GPU stalls or stays slow after warming up, start again on the CPU.
   */
  async #fallBackToCpu() {
    this.ready = false;
    this.hands.close();
    this.delegate = 'CPU';
    this.stats = { ...this.stats, ms: 0, rate: 0, count: 0 };
    this.recent = [];
    try { await this.#loadHands(); } catch (error) { this.onerror?.(error); }
  }

  /** Call for each new camera frame. Returns at once. */
  submit(video) {
    const now = performance.now();
    if (this.face?.ready && !this.face.busy && now - this.lastFace >= this.faceEvery) {
      this.lastFace = now;
      this.face.send(video);
    }
    if (this.local) return this.#runLocal(video, now);
    if (!this.ready) return;
    if (this.hands.busy) {
      this.waiting = video; // start on it as soon as the current frame is done
      if (this.hands.delegate === 'GPU' && now - this.hands.sentAt > STALLED) this.#fallBackToCpu();
      return;
    }
    // Start quickly with one hand; learn to see two once nobody is waiting on it.
    if (this.idle && !this.second && this.loaded && this.stats.count > 10) {
      this.second = true;
      this.hands.addSecond();
      return;
    }
    if (this.idle && Math.abs(now - this.hands.sentAt) < IDLE) return; // leave the GPU to the fog
    this.hands.send(video, { drawing: this.drawing });
  }

  /** Hands on this thread. Without a face worker, every third frame is for the face. */
  #runLocal(video, now) {
    const { local } = this;
    try {
      if (local.face && local.turn++ % 3 === 2) this.onface?.(local.face.detect(video, now));
      else this.#gotHands(local.hands.detect(video, now, { drawing: this.drawing }));
    } catch (error) { this.stats.error = String(error?.message ?? error); }
  }

  #gotHands(result) {
    const { stats, waiting } = this;
    this.waiting = null;
    if (result.error) { stats.error = result.error; return; }
    stats.count++;
    const warm = stats.count > 5; // the first few include compiling shaders
    if (warm) stats.ms += (result.ms - stats.ms) * (stats.ms ? 0.1 : 1);
    if (warm && !this.idle) {
      const rate = 1000 / Math.max(1, result.time - this.lastTime);
      stats.rate += (rate - stats.rate) * (stats.rate ? 0.1 : 1);
    }
    this.lastTime = result.time;
    this.idle = !result.hands.length;
    this.onresult?.(result);
    if (this.local) return;
    if (this.hands.delegate === 'GPU' && stats.count > 15 && stats.count <= 30) {
      // Judge only after the busy start. A real GPU, even a small one, is quicker
      // than the CPU; switching too early would slow the hands down for good.
      this.recent.push(result.ms);
      if (stats.count === 30 && Math.min(...this.recent) > 200) return void this.#fallBackToCpu();
    }
    if (waiting && !this.idle && this.ready) this.hands.send(waiting, { drawing: this.drawing });
  }
}
