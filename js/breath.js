// Recognises blowing. BreathDetector is pure signal processing (no browser
// APIs) so it can be unit-tested; Microphone connects it to Web Audio.
//
// Blowing is turbulent noise: energy rises across many frequency bands at once,
// including the low ones, with no pitch. Speech is loud but pitched. Hiss such
// as "sss" has no pitch but lacks low frequencies. Taps and clicks are too short.

const SIZE = 2048;
const BANDS = 14, LOW_HZ = 90, HIGH_HZ = 7500;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(angle * k), wi = Math.sin(angle * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr;
        re[j] = re[i] - tr; im[j] = im[i] - ti;
        re[i] += tr; im[i] += ti;
      }
    }
  }
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export class BreathDetector {
  constructor(sampleRate, { calibrationMs = 1600 } = {}) {
    this.sampleRate = sampleRate;
    this.calibrationMs = calibrationMs;
    this.sensitivity = 0.5; // 0..1
    this.window = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1)));
    this.re = new Float32Array(SIZE); this.im = new Float32Array(SIZE);
    const hz = (i) => LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / BANDS);
    this.edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.max(1, Math.round((hz(i) * SIZE) / sampleRate)));
    for (let i = 1; i <= BANDS; i++) this.edges[i] = Math.max(this.edges[i], this.edges[i - 1] + 1);
    this.centres = Array.from({ length: BANDS }, (_, i) => hz(i + 0.5));
    this.calibrate();
  }

  static get size() { return SIZE; }

  /** Relearn the room's background noise. */
  calibrate() {
    this.calibrating = true;
    this.elapsed = 0;
    this.history = [];
    this.floor = null;
    this.#quiet();
  }

  get calibrationProgress() { return this.calibrating ? clamp01(this.elapsed / this.calibrationMs) : 1; }

  /** Level above background, in dB, needed to count as a breath. */
  get threshold() { return 17 - 12 * this.sensitivity; }

  #quiet() {
    this.active = false; this.strength = 0; this.level = 0; this.pitch = 0;
    this.heldFor = 0; this.releasedFor = 0; this.activeFor = 0;
    this.sinceVoice = Infinity;
  }

  /** samples: SIZE floats in -1..1. dt: ms since the previous call. */
  process(samples, dt) {
    const { db, pitch } = this.#analyse(samples);
    if (this.calibrating) {
      this.elapsed += dt;
      // An all-zero buffer means the microphone has not started delivering yet.
      if (samples.some((v) => v !== 0)) this.history.push(db);
      else this.elapsed = 0;
      if (this.elapsed >= this.calibrationMs && this.history.length >= 12) {
        this.floor = db.map((_, b) => median(this.history.map((h) => h[b])));
        this.calibrating = false;
        this.history = [];
      }
      return this;
    }

    let level = 0, low = 0, lowCount = 0, broad = 0;
    const excess = db.map((v, b) => Math.min(40, Math.max(0, v - this.floor[b])));
    excess.forEach((e, b) => {
      level += e / BANDS;
      if (e > 5) broad += 1 / BANDS;
      if (this.centres[b] < 1200) { low += e; lowCount++; }
    });
    low /= lowCount;
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    this.level += (level - this.level) * ease(45);
    this.pitch += (pitch - this.pitch) * ease(70);

    const on = this.threshold, off = on * 0.55;
    // Measured on test signals: noise scores up to 0.16 for pitch, voices 0.38 or more.
    // Speech also contains breathy consonants, so wait a moment after any voicing.
    this.sinceVoice = this.pitch > 0.34 && this.level > off ? 0 : this.sinceVoice + dt;
    const breathy = this.pitch < 0.24 && this.sinceVoice > 350 && low > level * 0.75 && broad > 0.55;
    if (!this.active) {
      this.heldFor = this.level > on && breathy ? this.heldFor + dt : 0;
      if (this.heldFor > 130) { this.active = true; this.releasedFor = 0; this.activeFor = 0; }
    } else {
      this.activeFor += dt;
      this.releasedFor = this.level < off || this.pitch > 0.34 ? this.releasedFor + dt : 0;
      if (this.releasedFor > 110) { this.active = false; this.heldFor = 0; }
      // Nobody exhales for this long: it is a fan or a passing lorry. Learn it.
      if (this.activeFor > 12000) { this.floor = db; this.#quiet(); }
    }

    const target = this.active ? 0.3 + 0.7 * clamp01((this.level - off) / 20) : 0;
    this.strength += (target - this.strength) * ease(target > this.strength ? 90 : 160);
    if (!this.active && this.strength < 0.01) this.strength = 0;

    // Track slow changes in the room while nobody is blowing.
    if (!this.active && this.level < on) {
      db.forEach((v, b) => { this.floor[b] += (v - this.floor[b]) * ease(v < this.floor[b] ? 1500 : 9000); });
    }
    return this;
  }

  #analyse(samples) {
    const { re, im, edges } = this;
    for (let i = 0; i < SIZE; i++) { re[i] = samples[i] * this.window[i]; im[i] = 0; }
    fft(re, im);
    const db = [];
    const flat = new Float32Array(SIZE); // spectrum with its overall tilt removed
    for (let b = 0; b < BANDS; b++) {
      let sum = 1e-9;
      const count = edges[b + 1] - edges[b];
      for (let k = edges[b]; k < edges[b + 1]; k++) sum += re[k] * re[k] + im[k] * im[k];
      db.push(10 * Math.log10(sum / count));
    }
    // Pitch: the autocorrelation of the levelled spectrum peaks at the period of
    // a voice and stays near zero for noise.
    const top = Math.min(SIZE / 2 - 1, Math.round((1600 * SIZE) / this.sampleRate));
    const reach = Math.round((260 * SIZE) / this.sampleRate);
    const power = new Float32Array(top + reach + 1);
    for (let k = 1; k < power.length; k++) power[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
    const from = edges[0];
    let total = 0;
    let running = 0, count = 0;
    for (let k = from; k <= Math.min(from + reach, power.length - 1); k++) { running += power[k]; count++; }
    for (let k = from; k <= top; k++) {
      flat[k] = power[k] / (running / count + 1e-9);
      total += flat[k];
      const add = k + reach + 1, drop = k - reach;
      if (add < power.length) { running += power[add]; count++; }
      if (drop >= from) { running -= power[drop]; count--; }
    }
    re.fill(0); im.fill(0);
    for (let k = from; k <= top; k++) re[k] = re[SIZE - k] = flat[k];
    fft(re, im);
    let pitch = 0;
    for (let lag = Math.floor(this.sampleRate / 400); lag <= Math.ceil(this.sampleRate / 80); lag++) {
      pitch = Math.max(pitch, re[lag] / (2 * total + 1e-9));
    }
    return { db, pitch };
  }
}

const REASONS = {
  NotAllowedError: 'Microphone blocked',
  NotFoundError: 'No microphone found',
  NotReadableError: 'Microphone in use by another app',
};

export class Microphone {
  constructor() { this.detector = null; this.sensitivity = 0.5; this.onended = null; }

  get active() { return Boolean(this.stream); }

  async start() {
    this.stop();
    try {
      // Browser voice processing removes exactly the noise we listen for.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
    } catch (error) {
      throw new Error(REASONS[error.name] ?? `Microphone could not start (${error.name})`);
    }
    this.context = new (window.AudioContext ?? window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.context.resume().catch(() => {});
    this.source = this.context.createMediaStreamSource(this.stream);
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = BreathDetector.size;
    // Safari only pulls audio through a connected graph; the gain keeps it silent.
    const mute = this.context.createGain();
    mute.gain.value = 0;
    this.source.connect(this.analyser).connect(mute).connect(this.context.destination);
    this.samples = new Float32Array(BreathDetector.size);
    this.detector = new BreathDetector(this.context.sampleRate);
    this.last = performance.now();
    const { stream } = this;
    stream.getAudioTracks()[0].addEventListener('ended', () => {
      if (this.stream === stream) { this.stop(); this.onended?.(); }
    });
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.context?.close().catch(() => {});
    this.stream = this.context = this.detector = null;
  }

  calibrate() { this.detector?.calibrate(); }

  /** Call once per animation frame. Returns the detector, or null when off. */
  poll(now = performance.now()) {
    if (!this.detector) return null;
    if (this.context.state !== 'running') { this.context.resume().catch(() => {}); return this.detector; }
    const dt = now - this.last;
    if (dt < 12) return this.detector;
    this.last = now;
    this.analyser.getFloatTimeDomainData(this.samples);
    this.detector.sensitivity = this.sensitivity;
    return this.detector.process(this.samples, Math.min(dt, 100));
  }
}
