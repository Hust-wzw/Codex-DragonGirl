import { WHITE_EYE_SHAPES } from './white-eye-shapes.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a + (b - a) * t;
function pixel(data, x, y, width, height, c) {
  x = clamp(x, 0, width - 1);
  y = clamp(y, 0, height - 1);
  const ix = Math.min(width - 2, Math.floor(x)), iy = Math.min(height - 2, Math.floor(y));
  const offset = (iy * width + ix) * 4 + c, below = offset + width * 4;
  return mix(mix(data[offset], data[offset + 4], x - ix),
    mix(data[below], data[below + 4], x - ix), y - iy);
}
// Map the original artwork measurements to this presentation size. Every point
// is a column of the actual silhouette, including taper at the eyelash tips.
function contour(points, eye, width, height) {
  const sx = width / eye.width, sy = height / eye.height;
  return points.map(([x, ...ys]) => [(x - eye.x) * sx - .5, ...ys.map(y => (y - eye.y) * sy - .5)]);
}
function at(points, x) {
  if (x <= points[0][0]) return points[0];
  let a = 0, b = points.length - 1;
  if (x >= points[b][0]) return points[b];
  while (a + 1 < b) {
    const middle = (a + b) >> 1;
    if (points[middle][0] < x) a = middle;
    else b = middle;
  }
  const f = (x - points[a][0]) / (points[b][0] - points[a][0]);
  return points[a].map((v, i) => mix(v, points[b][i], f));
}
function cover(x, y, x0, x1, top, bottom, feather) {
  return clamp(.5 + Math.min(x - x0, x1 - x, y - top, bottom - y) / feather, 0, 1);
}

// Retain the taper at both ends of a lash when the portrait is displayed small.
// Cap at the actual source density so zooming never synthesizes artwork detail.
export function whiteEyeResolution(displayWidth, artworkWidth) {
  return Math.min(1, Math.max(.34, 2 * displayWidth * window.devicePixelRatio / artworkWidth));
}

export async function loadWhiteEyeShape(style, hair) {
  const shapes = WHITE_EYE_SHAPES[style] ?? (await import('./white-legacy-eye-shapes.js')).LEGACY_WHITE_EYE_SHAPES[style];
  const eyes = shapes?.[hair] ?? shapes?.[hair === 'straight-bangs' ? 'bangs' : 'loose'];
  if (eyes?.length !== 2 || eyes.some(eye => !eye.open?.length || !eye.closed?.length)) {
    throw new Error(`白衣眼睑缺少对应的轮廓：${style}/${hair}`);
  }
  return eyes;
}

export function prepareWhiteBlink(image, eye, context, open, prayer = false) {
  const { width, height } = context.canvas;
  function readLayer(layer) {
    context.clearRect(0, 0, width, height);
    context.drawImage(layer, eye.x, eye.y, eye.width, eye.height, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  }
  const closed = readLayer(image.whiteBlink);
  const cleanPatch = readLayer(image.whiteBlinkClean);
  const morph = createWhiteBlink(open, closed, width, height, eye,
    { shape: image.whiteBlinkShape[eye.fixedFaceEdge ? 0 : 1], cleanPatch, prayer });
  return { morph, frame: context.createImageData(width, height), gaze: open.slice() };
}

// Prayer holds the same eyelids as a natural blink. During the short enter /
// exit motion, only these two patches change. The held pose is the native art.
export function createPrayerBlink(image, eyes, scale) {
  const patches = eyes.map(eye => {
    const canvas = new OffscreenCanvas(Math.ceil(eye.width * scale), Math.ceil(eye.height * scale));
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, eye.x, eye.y, eye.width, eye.height, 0, 0, canvas.width, canvas.height);
    const open = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const { morph, frame } = prepareWhiteBlink(image, eye, ctx, open, true);
    return { eye, ctx, morph, frame };
  });
  return function paint(context, fraction) {
    for (const { eye, ctx, morph, frame } of patches) {
      morph.paint(frame.data, fraction);
      ctx.putImageData(frame, 0, 0);
      context.clearRect(eye.x, eye.y, eye.width, eye.height);
      context.drawImage(ctx.canvas, eye.x, eye.y, eye.width, eye.height);
    }
  };
}

export function createWhiteBlink(open, patch, width, height, eye, {style, hair, shape, cleanPatch, prayer = false}) {
  // Artwork baking for the original knit/enamel packs also uses this morph.
  shape ??= WHITE_EYE_SHAPES[style][hair === 'straight-bangs' ? 'bangs' : 'loose'][eye.fixedFaceEdge ? 0 : 1];
  const opened = contour(shape.open, eye, width, height);
  const shut = contour(shape.closed, eye, width, height);
  const o0 = opened[0][0], o1 = opened.at(-1)[0], c0 = shut[0][0], c1 = shut.at(-1)[0];
  const sy = height / eye.height;
  const closed = open.slice(), clean = open.slice();
  const first = new Int32Array(width).fill(height), last = new Int32Array(width).fill(-1);
  for (let i = 0; i < patch.length; i += 4) {
    const a = patch[i + 3] / 255;
    if (!a) continue;
    const x = (i / 4) % width, y = Math.floor(i / (4 * width));
    first[x] = Math.min(first[x], y); last[x] = y;
    const cleanAlpha = cleanPatch[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      closed[i + c] = mix(open[i + c], patch[i + c], a);
      clean[i + c] = mix(open[i + c], cleanPatch[i + c], cleanAlpha);
    }
    closed[i + 3] = mix(open[i + 3], 255, a);
  }
  const edge = Math.max(.85, sy * 2.2), collar = Math.max(1.75, sy * 7);
  if (prayer) return createPrayerMorph({ open, closed, clean, patch, width, height, opened, shut, first, last, edge });
  return {
    paint(output, t, gaze = open, preserveOutside = false, dx = 0, dy = 0, eyeTexture = open) {
      if (!preserveOutside) output.set(gaze);
      const x0 = mix(o0, c0, t) + dx, x1 = mix(o1, c1, t) + dx;
      // At each end, the photographed/drawn artwork is the reference. Fade the
      // subpixel resampling in over the first few percent of travel, and back
      // out near closure. This also keeps highlights steady at neutral gaze.
      const fromOpen = clamp(t / .10, 0, 1), intoClosed = clamp((t - .91) / .09, 0, 1);
      for (let x = 0; x < width; x++) {
        if (last[x] < first[x]) continue;
        const [, oldTop, , oldBottom] = at(opened, x - dx);
        const u = clamp((x - x0) / (x1 - x0), 0, 1);
        const ox = mix(o0, o1, u), cx = mix(c0, c1, u);
        const [, ot, ob, ib] = at(opened, ox), [, ct, cb] = at(shut, cx);
        const top = mix(ot, ct, t) + dy, lid = mix(ob, cb, t) + dy, bottom = mix(ib, cb, t) + dy;
        for (let y = first[x]; y <= last[x]; y++) {
          const i = 4 * (y * width + x);
          if (!patch[i + 3]) continue;
          if (t >= 1 || t <= 0) {
            const endpoint = t >= 1 ? closed : gaze;
            for (let c = 0; c < 4; c++) output[i + c] = endpoint[i + c];
            continue;
          }
          // The foreground hair and skin never move. Remove the old eye, then
          // lay the changing eye silhouette on this stationary textured face.
          const oldEye = cover(x - dx, y - dy, o0 - collar, o1 + collar, oldTop - collar, oldBottom + collar, edge);
          const background = Math.max(oldEye, t);
          const visible = cover(x, y, x0, x1, top, bottom, edge);
          const lash = y <= lid || ib - ob < .5;
          const frac = lash ? clamp((y - top) / Math.max(.01, lid - top), 0, 1)
            : clamp((y - lid) / Math.max(.01, bottom - lid), 0, 1);
          const oy = lash ? mix(ot, ob, frac) : mix(ob, ib, frac);
          for (let c = 0; c < 3; c++) {
            const skin = mix(gaze[i + c], clean[i + c], background);
            let painted = skin;
            if (visible) {
              let texture = pixel(eyeTexture, ox, oy, width, height, c);
              if (lash) texture = mix(texture, pixel(closed, cx, mix(ct, cb, frac), width, height, c), t);
              painted = mix(skin, texture, visible);
            }
            output[i + c] = mix(mix(gaze[i + c], painted, fromOpen), closed[i + c], intoClosed);
          }
          output[i + 3] = mix(gaze[i + 3], closed[i + 3], t);
        }
      }
    },
  };
}

// 祈祷的慢闭眼保留虹膜的纹理坐标。移动的是睫毛和虹膜下缘，
// 遮挡区域露出当前发型的脸部底图，避免将浅色皮肤边带着一起移动。
function createPrayerMorph({ open, closed, clean, patch, width, height, opened, shut, first, last, edge }) {
  function inkLayer(art) {
    const ink = new Uint8ClampedArray(art.length);
    for (let i = 0; i < art.length; i += 4) {
      const light = (art[i] + 2 * art[i + 1] + art[i + 2]) / 4;
      const background = (clean[i] + 2 * clean[i + 1] + clean[i + 2]) / 4;
      const alpha = clamp(Math.max((195 - light) / 38, (background - light - 5) / 42), 0, 1);
      for (let c = 0; c < 3; c++) ink[i + c] = art[i + c] * alpha;
      ink[i + 3] = alpha * 255;
    }
    return ink;
  }
  const openInk = inkLayer(open), closedInk = inkLayer(closed);
  const o0 = opened[0][0], o1 = opened.at(-1)[0];
  const c0 = shut[0][0], c1 = shut.at(-1)[0];
  const smooth = n => { const s = clamp(n, 0, 1); return s * s * (3 - 2 * s); };
  return {
    paint(output, fraction) {
      const t = clamp(fraction, 0, 1);
      const x0 = mix(o0, c0, t), x1 = mix(o1, c1, t);
      const enter = smooth(t / .10), finish = smooth((t - .90) / .10);
      const irisVisibility = 1 - smooth((t - .70) / .22);
      for (let x = 0; x < width; x++) {
        if (first[x] > last[x]) continue;
        const u = clamp((x - x0) / (x1 - x0), 0, 1);
        const ox = mix(o0, o1, u), cx = mix(c0, c1, u);
        const [, ot, ob] = at(opened, ox), [, ct, cb] = at(shut, cx);
        const [, , originalLid, originalBottom] = at(opened, x);
        const top = mix(ot, ct, t), lid = mix(ob, cb, t);
        const bottom = mix(originalBottom, cb, t);
        for (let y = first[x]; y <= last[x]; y++) {
          const i = 4 * (y * width + x);
          if (!patch[i + 3]) continue;
          // The outer lash tails have no iris below them, even while the
          // moving lid is passing through the corresponding source column.
          const iris = originalBottom - originalLid < edge ? 0 : irisVisibility *
            cover(x, y, o0, o1, Math.max(lid, originalLid), Math.min(bottom, originalBottom), edge);
          const lash = cover(x, y, x0, x1, top, lid, edge);
          const v = clamp((y - top) / Math.max(.01, lid - top), 0, 1);
          const oy = mix(ot, ob, v), cy = mix(ct, cb, v);
          const lashAlpha = lash ? mix(pixel(openInk, ox, oy, width, height, 3),
            pixel(closedInk, cx, cy, width, height, 3), t) / 255 : 0;
          const rim = iris * smooth(1 - (bottom - y) / (edge * 3.4));
          for (let c = 0; c < 3; c++) {
            let color = mix(clean[i + c], open[i + c], iris);
            if (rim) color = mix(color, pixel(open, x, y + originalBottom - bottom, width, height, c), rim);
            if (lash > 0) {
              const startInk = pixel(openInk, ox, oy, width, height, c);
              const endInk = pixel(closedInk, cx, cy, width, height, c);
              color = color * (1 - lash * lashAlpha) + lash * mix(startInk, endInk, t);
            }
            output[i + c] = mix(mix(open[i + c], color, enter), closed[i + c], finish);
          }
          output[i + 3] = mix(open[i + 3], closed[i + 3], t);
        }
      }
    },
  };
}
