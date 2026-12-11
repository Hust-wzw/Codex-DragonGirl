// 各动画共享一个超时检查。平时只用浏览器的绘制帧，静止后不轮询。
const STALL_MS = 360;
const pending = new Map();
let watchdog = null;

function armWatchdog() {
  if (watchdog !== null || !pending.size) return;
  const oldest = pending.values().next().value;
  watchdog = setTimeout(checkFrames, Math.max(1, Math.ceil(oldest.due - performance.now())));
}

function checkFrames() {
  watchdog = null;
  const now = performance.now();
  try {
    for (const [id, frame] of [...pending]) {
      if (frame.due > now) break;
      if (pending.get(id) !== frame) continue;
      // 原回调即便迟到也不能再次推进动作。用真实经过时间恢复，不补播旧帧。
      pending.delete(id);
      cancelAnimationFrame(id);
      frame.paint(now);
    }
  } finally {
    armWatchdog();
  }
}

export function requestMotionFrame(paint) {
  const frame = { paint, due: performance.now() + STALL_MS };
  const id = requestAnimationFrame(time => {
    if (pending.get(id) !== frame) return;
    // 绘制正常完成才解除保护。单次绘制异常仍上报，超时检查只重试一次。
    paint(time);
    pending.delete(id);
  });
  pending.set(id, frame);
  armWatchdog();
  return id;
}

export function cancelMotionFrame(id) {
  if (!pending.delete(id)) return;
  cancelAnimationFrame(id);
  if (!pending.size) {
    clearTimeout(watchdog);
    watchdog = null;
  }
}
