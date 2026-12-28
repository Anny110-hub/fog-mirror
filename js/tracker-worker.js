// Runs landmark detection off the main thread: one worker for hands, one for the
// face. Receives camera frames as ImageBitmaps, returns landmark coordinates and
// expression scores, and keeps nothing.

// Belt and braces: refuse any request that would leave this origin.
const nativeFetch = self.fetch.bind(self);
self.fetch = (input, init) => {
  const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, self.location.href);
  if (target.origin !== self.location.origin) return Promise.reject(new TypeError(`Blocked request to ${target.origin}`));
  return nativeFetch(input, init);
};

let landmarker;
self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      const core = await import('./tracker-core.js');
      landmarker = await (data.kind === 'face' ? core.createFace : core.createHands)(data.options);
      self.postMessage({ type: 'ready', delegate: landmarker.delegate });
    } catch (error) {
      self.postMessage({ type: 'failed', message: String(error?.message ?? error) });
    }
    return;
  }
  if (data.type === 'second') {
    try { await landmarker.addSecond(); } catch { /* one hand still works */ }
    self.postMessage({ type: 'second' });
    return;
  }
  try {
    self.postMessage({ type: 'result', ...landmarker.detect(data.image, data.time, data.options) });
  } catch (error) {
    self.postMessage({ type: 'result', error: String(error?.message ?? error) });
  } finally {
    data.image.close();
  }
};
