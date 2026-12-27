// Keep a completed frame visible during a drag even if a newer value is waiting.
// Invalidating a scene also cancels publication of any frame already on the GPU.
type RenderFrame = (sceneIsCurrent: () => boolean) => Promise<void>;

export class PreviewFrameQueue {
  private scene = 0;
  private next?: RenderFrame;
  private running = false;

  submit(frame: RenderFrame) {
    this.next = frame;
    if (!this.running) void this.drain();
  }

  invalidate() {
    this.scene++;
    this.next = undefined;
  }

  private async drain() {
    this.running = true;
    try {
      while (this.next) {
        const frame = this.next;
        const scene = this.scene;
        this.next = undefined;
        await frame(() => scene === this.scene);
      }
    } finally {
      this.running = false;
    }
  }
}
