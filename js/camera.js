const REASONS = {
  NotAllowedError: 'Camera access is blocked. Allow it in the browser’s site settings, then try again.',
  NotFoundError: 'No camera was found. Connect one, then try again.',
  NotReadableError: 'The camera is in use by another app. Close that app, then try again.',
};

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.frame = 0; // increases once per decoded camera frame
    this.onended = null;
  }

  get active() { return Boolean(this.stream) && this.video.videoWidth > 0; }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('The camera needs a secure page. Open this over https:// or on localhost.');
    }
    this.stop();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 }, height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      });
    } catch (error) {
      throw new Error(REASONS[error.name] ?? `The camera could not start (${error.name}).`);
    }
    this.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (this.stream !== stream) return;
      this.stop();
      this.onended?.();
    });
    this.video.srcObject = stream;
    await this.video.play();
    this.#watchFrames(stream);
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  #watchFrames(stream) {
    const { video } = this;
    if (video.requestVideoFrameCallback) {
      const tick = () => {
        if (this.stream !== stream) return;
        this.frame++;
        video.requestVideoFrameCallback(tick);
      };
      video.requestVideoFrameCallback(tick);
    } else {
      let last = -1;
      const poll = () => {
        if (this.stream !== stream) return;
        if (video.currentTime !== last) { last = video.currentTime; this.frame++; }
        requestAnimationFrame(poll);
      };
      poll();
    }
  }
}
