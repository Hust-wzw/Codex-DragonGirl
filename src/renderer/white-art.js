import { EYE_ARTWORK } from '../shared/gaze.js';
import { DRAGON_HAIRSTYLES } from '../shared/dragon-gear.js';
import { loadWhiteEyeShape } from './white-blink.js';

const root = new URL('../../assets/characters/white-art/', import.meta.url);
const stylePacks = new Map();
const actionsByPlate = new WeakMap();
let irisMasks;
let preparingMask;

async function decode(url, width, height) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height)
    throw new Error('白衣画稿与动作坐标不符：' + url);
  return image;
}

function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// 彩铅与羊毛的眼部可接近灰色。用原画定位虹膜，仅改变画稿相同位置的色相。
function prepareMask() {
  preparingMask ??= (async () => {
    const { width, height, eyes } = EYE_ARTWORK;
    const native = await decode(new URL('../codex-dragon-girl-loose.png', root), width, height);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(native, 0, 0);
    irisMasks = eyes.map(({ iris }) => {
      const rx = iris.rx + 23, ry = iris.ry + 22;
      const x = iris.cx - rx, y = iris.cy - ry, w = rx * 2, h = ry * 2;
      const rgba = ctx.getImageData(x, y, w, h).data, weights = new Float32Array(w * h);
      for (let p = 0; p < weights.length; p++) {
        const i = 4 * p, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        if (b <= 55 || !rgba[i + 3]) continue;
        const edge = Math.hypot((x + p % w - iris.cx) / (iris.rx + 16),
          (y + Math.floor(p / w) - iris.cy) / (iris.ry + 15));
        weights[p] = smooth((1.12 - edge) / .19) * smooth((b - r - 8) / 16) * smooth((r - g - 2) / 9);
      }
      return { x, y, w, h, weights };
    });
  })().catch(error => { preparingMask = undefined; throw error; });
  return preparingMask;
}

export function tintWhiteArtEyes(ctx, tone) {
  if (tone === null || !irisMasks) return;
  const target = [1, 3, 5].map(offset => Number.parseInt(tone.slice(offset, offset + 2), 16));
  for (const { x, y, w, h, weights } of irisMasks) {
    const region = ctx.getImageData(x, y, w, h), rgba = region.data;
    for (let p = 0; p < weights.length; p++) {
      if (!weights[p]) continue;
      const i = p * 4, l = .21 * rgba[i] + .72 * rgba[i + 1] + .07 * rgba[i + 2];
      const mix = weights[p] * smooth((l - 30) / 35) * smooth((246 - l) / 27);
      for (let c = 0; c < 3; c++) {
        const shade = l < 145 ? target[c] * l / 145 : target[c] + (255 - target[c]) * (l - 145) / 110;
        rgba[i + c] += (shade - rgba[i + c]) * mix;
      }
    }
    ctx.putImageData(region, x, y);
  }
}

function hasPerHairActions(style) {
  return style === 'knit' || style === 'enamel';
}

function correctForelock(image, correction) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth ?? image.width;
  canvas.height = image.naturalHeight ?? image.height;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  // Preserve the alpha footprint of a transparent eyelid or expression layer.
  context.globalCompositeOperation = 'source-atop';
  context.drawImage(correction, 0, 0);
  return canvas;
}

function correctExpressionAtlas(image, correction) {
  const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  context.globalCompositeOperation = 'source-atop';
  const [left, right] = EYE_ARTWORK.eyes;
  for (let y = 0; y < canvas.height; y += right.height) {
    for (const eye of EYE_ARTWORK.eyes) {
      context.drawImage(correction, eye.x, eye.y, eye.width, eye.height,
        eye === left ? 0 : left.width, y, eye.width, eye.height);
    }
  }
  return canvas;
}

export async function loadWhiteEyelids(style, hair) {
  const { width, height } = EYE_ARTWORK;
  const url = suffix => new URL(`${style}/${hair}-${suffix}.webp`, root);
  const [whiteBlink, whiteBlinkClean, whiteBlinkShape] = await Promise.all([
    decode(url('blink'), width, height), decode(url('clean'), width, height), loadWhiteEyeShape(style, hair),
  ]);
  return { whiteBlink, whiteBlinkClean, whiteBlinkShape };
}

export async function loadWhitePlate(style, hair) {
  const { width, height } = EYE_ARTWORK;
  const needsForelock = hair === 'straight-bangs' && ['pencil', 'papercut', 'wool'].includes(style);
  const [image, actions, eyelids, forelock] = await Promise.all([
    decode(new URL(`${style}/${hair}.webp`, root), width, height), loadWhiteActions(style),
    loadWhiteEyelids(style, hair), needsForelock ? decode(new URL(`${style}/${hair}-forelock.webp`, root), width, height) : null,
    prepareMask(),
  ]);
  // Native eyes and ear motion sample this canvas and check the original asset identity in the layout.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const base = canvas.getContext('2d');
  base.drawImage(image, 0, 0);
  if (forelock) base.drawImage(forelock, 0, 0);
  canvas.dataset.whiteArtStyle = style;
  Object.assign(canvas, eyelids);
  if (hasPerHairActions(style)) {
    // These styles supply only the sad eye changes so each hairstyle keeps its own fringe.
    const sad = document.createElement('canvas');
    sad.width = width;
    sad.height = height;
    sad.dataset.whiteArtStyle = style;
    const context = sad.getContext('2d');
    context.drawImage(canvas, 0, 0);
    context.drawImage(actions.sad, 0, 0);
    const hairRow = DRAGON_HAIRSTYLES.findIndex(({ id }) => id === hair);
    const expressions = new OffscreenCanvas(700, 984);
    expressions.getContext('2d').drawImage(actions.expressions, 0, hairRow * 984, 700, 984, 0, 0, 700, 984);
    actionsByPlate.set(canvas, { ...actions, sad, expressions });
  } else if (forelock) {
    canvas.whiteBlink = correctForelock(eyelids.whiteBlink, forelock);
    canvas.whiteBlinkClean = correctForelock(eyelids.whiteBlinkClean, forelock);
    const sad = correctForelock(actions.sad, forelock);
    sad.dataset.whiteArtStyle = style;
    actionsByPlate.set(canvas, { ...actions, sad, expressions: correctExpressionAtlas(actions.expressions, forelock) });
  } else {
    actionsByPlate.set(canvas, actions);
  }
  return canvas;
}

// Both the dashboard and the companion only commit a material with a complete set of motion artwork.
export function whiteActionsForPlate(canvas) {
  return actionsByPlate.get(canvas);
}

function loadWhiteActions(style) {
  if (stylePacks.has(style)) return stylePacks.get(style);
  const perHair = hasPerHairActions(style);
  const prayerHeight = 273 * (perHair ? DRAGON_HAIRSTYLES.length : 2);
  const expressionHeight = 984 * (perHair ? DRAGON_HAIRSTYLES.length : 1);
  const assets = [
    ['sad', 1330, 1182], ['prayer-eyes', 1436, prayerHeight], ['prayer-hands', 1330, 1182],
    ['expressions', 700, expressionHeight], ['plate', 636, 298], ['bottle', 168, 318],
  ];
  const pack = Promise.all(assets.map(async ([id, w, h]) =>
    [id, await decode(new URL(style + '/' + id + '.webp', root), w, h)]
  )).then(pairs => Object.fromEntries(pairs)).catch(error => {
    if (stylePacks.get(style) === pack) stylePacks.delete(style);
    throw error;
  });
  // Plates retain their own decoded actions. Only the most recent additional lookup stays cached.
  stylePacks.clear();
  stylePacks.set(style, pack);
  return pack;
}
