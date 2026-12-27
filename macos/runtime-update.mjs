import { statSync, watchFile, unwatchFile } from "node:fs";
import { isAbsolute } from "node:path";
import process from "node:process";

// An app-bundled Node can move into the updater's trash while the agent is alive.
// macOS can no longer identify that process as the sender of PowerPoint events.
export function runtimeReplaced(initial, current) {
  return current.ino !== 0 && (current.mode & 0o170000) === 0o100000 && (current.mode & 0o111) !== 0 &&
    (initial.dev !== current.dev || initial.ino !== current.ino);
}

export function runtimeDrain(restart) {
  let pending = 0, replaced = false, finished = false;
  function check() {
    if (!replaced || finished || pending) return;
    finished = true;
    restart();
  }
  return {
    begin() {
      pending++;
      return () => { pending--; check(); };
    },
    replace() { replaced = true; check(); }
  };
}

export function watchRuntime(drain) {
  // Only the KeepAlive job installed by LiquidSlide has a supervisor to relaunch it.
  if (process.env.XPC_SERVICE_NAME !== "org.liquidslide.powerpoint") return;
  const path = isAbsolute(process.argv0) ? process.argv0 : process.execPath;
  const initial = statSync(path, {throwIfNoEntry:false});
  if (!initial) return;
  function changed(current) {
    if (!runtimeReplaced(initial,current)) return;
    unwatchFile(path,changed);
    drain.replace();
  }
  watchFile(path,{persistent:false,interval:2000},changed);
}
