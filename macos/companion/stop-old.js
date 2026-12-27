/* global ObjC, $ */
// osascript -l JavaScript stop-old.js <installed releases directory> [release to keep]
ObjC.import("AppKit");
ObjC.bindFunction("kill", ["int", ["int", "int"]]);

function runningCopies() {
    const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier("org.liquidslide.inspector");
    const copies = [];
    for (let index = 0; index < apps.count; index++) copies.push(apps.objectAtIndex(index));
    return copies;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- osascript invokes this JXA entry point.
function run(argv) {
    const prefix = argv[0] + "/";
    const keep = argv[1] ? argv[1] + "/LiquidSlide.app" : null;
    for (const app of runningCopies()) {
        const path = ObjC.unwrap(app.bundleURL.path);
        if (!path.startsWith(prefix) || path === keep) continue;
        const pid = app.processIdentifier;
        const stillRunning = () => runningCopies().some(copy => copy.processIdentifier === pid) && $.kill(pid, 0) === 0;
        if (!app.terminate && stillRunning()) throw Error("无法请求 LiquidSlide 工作台退出。请关闭工作台窗口后重试。");
        for (let attempt = 0; attempt < 150 && stillRunning(); attempt++) {
            $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
        }
        if (stillRunning()) throw Error("LiquidSlide 工作台仍在运行。请关闭工作台窗口后重试。");
    }
}
