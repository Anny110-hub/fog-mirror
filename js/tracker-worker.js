// Runs landmark detection off the main thread. Receives camera frames as
// ImageBitmaps, returns landmark coordinates, and keeps nothing.

// Belt and braces: refuse any request that would leave this origin.
const nativeFetch = self.fetch.bind(self);
self.fetch = (input, init) => {
  const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, self.location.href);
  if (target.origin !== self.location.origin) return Promise.reject(new TypeError(`Blocked request to ${target.origin}`));
  return nativeFetch(input, init);
};

let landmarkers;
self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      const { createLandmarkers } = await import('./tracker-core.js');
      landmarkers = await createLandmarkers(data.options);
      self.postMessage({ type: 'ready', delegate: landmarkers.delegate });
    } catch (error) {
      self.postMessage({ type: 'failed', message: String(error?.message ?? error) });
    }
    return;
  }
  try {
    self.postMessage({ type: 'result', ...landmarkers.detect(data.image, data.time, data.withFace) });
  } catch (error) {
    self.postMessage({ type: 'result', hands: [], error: String(error?.message ?? error) });
  } finally {
    data.image.close();
  }
};
