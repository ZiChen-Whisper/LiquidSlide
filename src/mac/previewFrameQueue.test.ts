import { expect, it } from "vitest";
import { PreviewFrameQueue } from "./previewFrameQueue";

function frames() {
  const queue = new PreviewFrameQueue();
  const started: number[] = [], displayed: number[] = [];
  let finish!: () => void;
  function submit(value: number) {
    queue.submit(async current => {
      started.push(value);
      await new Promise<void>(resolve => { finish = resolve; });
      if (current()) displayed.push(value);
    });
  }
  async function complete() {
    finish();
    await Promise.resolve();
    await Promise.resolve();
  }
  return { queue, started, displayed, submit, complete };
}

it("shows frames throughout a drag and drains its final value without queuing every edit", async () => {
  const f = frames();
  f.submit(1); f.submit(2); f.submit(3);
  expect(f.started).toEqual([1]);
  await f.complete();
  expect(f.started).toEqual([1, 3]);
  f.submit(4); f.submit(5);
  await f.complete();
  expect(f.displayed).toEqual([1, 3]);
  await f.complete();
  expect(f.displayed).toEqual([1, 3, 5]);
});

it("drops both pending and running results on scene changes and close", async () => {
  const f = frames();
  f.submit(1); f.submit(2);
  f.queue.invalidate();
  f.submit(3);
  await f.complete();
  expect(f.started).toEqual([1, 3]);
  expect(f.displayed).toEqual([]);
  await f.complete();
  f.submit(4); f.submit(5); f.queue.invalidate();
  await f.complete();
  expect(f.displayed).toEqual([3]);
  expect(f.started).toEqual([1, 3, 4]);
});
