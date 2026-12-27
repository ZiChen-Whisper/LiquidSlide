// A revision avoids losing a filesystem/queue event between checking for work and waiting.
import { setTimeout, clearTimeout } from "node:timers";

export function createWakeup() {
  let revision = 0;
  const waiting = new Set();
  return {
    get revision() { return revision; },
    notify() {
      revision++;
      for (const finish of waiting) finish();
    },
    wait(observed, signal) {
      if (observed !== revision || signal?.aborted) return Promise.resolve();
      return new Promise(resolve => {
        function finish() {
          clearTimeout(timer);
          waiting.delete(finish);
          signal?.removeEventListener("abort", finish);
          resolve();
        }
        const timer = setTimeout(finish, 8000);
        waiting.add(finish);
        signal?.addEventListener("abort", finish, {once:true});
      });
    }
  };
}
