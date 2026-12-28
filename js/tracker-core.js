// Loads both MediaPipe landmarkers from this site's own files and runs them.
// Used inside the worker, or on the page itself when a worker is unavailable.
import { FaceLandmarker, FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const url = (path) => new URL(`../vendor/${path}`, import.meta.url).href;

/**
 * MediaPipe clears `ModuleFactory` after creating each task and expects the
 * loader script to set it again. An ES module is only evaluated once, so the
 * second task would fail with "ModuleFactory not set". Remember the factory.
 */
function keepModuleFactory() {
  let factory = self.ModuleFactory;
  Object.defineProperty(self, 'ModuleFactory', {
    configurable: true,
    get: () => factory,
    set: (value) => { if (value) factory = value; },
  });
}

export async function createLandmarkers({ delegate = 'GPU', useModule = true } = {}) {
  if (useModule) keepModuleFactory();
  const fileset = await FilesetResolver.forVisionTasks(url('mediapipe/wasm'), useModule);
  const build = async (Task, model, options) => {
    const make = (chosen) => Task.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: url(`models/${model}.task`), delegate: chosen },
      runningMode: 'VIDEO',
      ...options,
    });
    try {
      return { task: await make(delegate), delegate };
    } catch (error) {
      if (delegate === 'CPU') throw error;
      return { task: await make('CPU'), delegate: 'CPU' };
    }
  };
  const hands = await build(HandLandmarker, 'hand_landmarker', {
    numHands: 2, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
  });
  const face = await build(FaceLandmarker, 'face_landmarker', {
    numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false,
  });

  let lastTime = 0;
  return {
    delegate: `${hands.delegate}/${face.delegate}`,
    detect(image, time, withFace) {
      const started = performance.now();
      const t = (lastTime = Math.max(lastTime + 1, Math.round(time))); // must strictly increase
      const h = hands.task.detectForVideo(image, t);
      const result = {
        hands: h.landmarks.map((points, i) => ({ points, side: h.handedness[i]?.[0]?.categoryName ?? '' })),
      };
      if (withFace) result.face = face.task.detectForVideo(image, t).faceLandmarks[0] ?? null;
      result.ms = performance.now() - started;
      return result;
    },
  };
}
