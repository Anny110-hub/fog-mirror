// Loads the MediaPipe landmarkers from this site's own files and runs them.
// Used inside the workers, or on the page itself when workers are unavailable.
import { FaceLandmarker, FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { HandSearch } from './hand-search.js';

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

async function builder(delegate, useModule) {
  if (useModule) keepModuleFactory();
  const fileset = await FilesetResolver.forVisionTasks(url('mediapipe/wasm'), useModule);
  return async (Task, model, options) => {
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
}

/**
 * The first run compiles the model's GPU programs, which can take seconds. Do it
 * while loading, on a blank picture, so that it is not mistaken for a slow GPU.
 */
function warmUp(run) {
  const blank = new ImageData(320, 180);
  blank.data.fill(255);
  run(blank, 1);
}

/** Runs detect() with timing, and with the strictly increasing times MediaPipe needs. */
function timed(delegate, detect) {
  let last = 1; // warmUp() used 1
  return {
    delegate,
    detect(image, time, options) {
      const started = performance.now();
      last = Math.max(last + 1, Math.round(time));
      const result = detect(image, last, options);
      return { ...result, time, ms: performance.now() - started };
    },
  };
}

export async function createHands({ delegate = 'GPU', useModule = true } = {}) {
  const build = await builder(delegate, useModule);
  const make = async (numHands) => {
    const made = await build(HandLandmarker, 'hand_landmarker', {
      numHands, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
    });
    const run = (image, time) => {
      const found = made.task.detectForVideo(image, time);
      return found.landmarks.map((points, i) => ({ points, side: found.handedness[i]?.[0]?.categoryName ?? '' }));
    };
    return { run, delegate: made.delegate };
  };
  const one = await make(1);
  warmUp(one.run);
  const search = new HandSearch(one.run);
  const hands = timed(one.delegate, (image, time, { drawing } = {}) => ({ hands: search.detect(image, time, drawing) }));
  /** Add the two-hand model. Takes a few seconds, so call it when no hand is in view. */
  hands.addSecond = async () => {
    const two = await make(2);
    warmUp(two.run);
    search.two = two.run;
  };
  return hands;
}

export async function createFace({ delegate = 'CPU', useModule = true } = {}) {
  const build = await builder(delegate, useModule);
  const { task, delegate: used } = await build(FaceLandmarker, 'face_landmarker', {
    numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: false,
  });
  warmUp((image, time) => task.detectForVideo(image, time));
  return timed(used, (image, time) => {
    const found = task.detectForVideo(image, time);
    const points = found.faceLandmarks[0];
    if (!points) return { face: null };
    const shapes = Object.fromEntries((found.faceBlendshapes[0]?.categories ?? []).map((c) => [c.categoryName, c.score]));
    return { face: { points, shapes } };
  });
}
