import { EYE_ARTWORK } from '../shared/gaze.js';
import { DRAGON_HAIRSTYLES } from '../shared/dragon-gear.js';
import { whiteEyelidBase } from '../shared/white-art-style.js';
import { loadWhiteEyeShape } from './white-blink.js';

// 每张立绘关联的动作素材可随画布一起释放。
const root = new URL('../../assets/characters/white-art/', import.meta.url);
const stylePacks = new Map();
const actionsByPlate = new WeakMap();
let irisMasks;
let preparingMask;

// 检查解码尺寸，避免图层与标定坐标错位。
async function decode(url, width, height) {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height)
    throw new Error('白衣画稿与动作坐标不符：' + url);
  return image;
}

// 平滑处理虹膜蒙版边缘，避免留下色环。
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

// 按原有明暗改变虹膜颜色，保留材质纹理和高光。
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

// 针织和珐琅为六款发型分别提供动作切片。
function hasPerHairActions(style) {
  return style === 'knit' || style === 'enamel';
}

// 修复齐刘海在动作图层上露出的发丝。
function correctForelock(image, correction) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth ?? image.width;
  canvas.height = image.naturalHeight ?? image.height;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  // 仅覆盖已有像素，保留透明轮廓。
  context.globalCompositeOperation = 'source-atop';
  context.drawImage(correction, 0, 0);
  return canvas;
}

// 按图集的行和左右眼偏移逐块修复发际线。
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

// 只有字节完全相同的闭眼图与底图共用文件，轮廓坐标仍按实际发型读取。
export async function loadWhiteEyelids(style, hair) {
  const { width, height } = EYE_ARTWORK;
  const base = whiteEyelidBase(style, hair);
  // 同一发型的闭眼图与底图始终成对加载。
  const url = suffix => new URL(`${style}/${base}-${suffix}.webp`, root);
  const [whiteBlink, whiteBlinkClean, whiteBlinkShape] = await Promise.all([
    decode(url('blink'), width, height), decode(url('clean'), width, height), loadWhiteEyeShape(style, hair),
  ]);
  return { whiteBlink, whiteBlinkClean, whiteBlinkShape };
}

// 并行准备立绘、动作、眼睑和瞳色蒙版。
export async function loadWhitePlate(style, hair) {
  const { width, height } = EYE_ARTWORK;
  const needsForelock = hair === 'straight-bangs' && ['pencil', 'papercut', 'wool'].includes(style);
  const [image, actions, eyelids, forelock] = await Promise.all([
    decode(new URL(`${style}/${hair}.webp`, root), width, height), loadWhiteActions(style),
    loadWhiteEyelids(style, hair), needsForelock ? decode(new URL(`${style}/${hair}-forelock.webp`, root), width, height) : null,
    prepareMask(),
  ]);
  // 视线与动耳逻辑从这张画布取样，布局沿用原发型标识。
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const base = canvas.getContext('2d');
  base.drawImage(image, 0, 0);
  if (forelock) base.drawImage(forelock, 0, 0);
  canvas.dataset.whiteArtStyle = style;
  Object.assign(canvas, eyelids);
  if (hasPerHairActions(style)) {
    // 只叠加含泪眼部差异，保留当前发型的刘海。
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

// 按立绘查找对应动作，避免切换时混用不同画风。
export function whiteActionsForPlate(canvas) {
  return actionsByPlate.get(canvas);
}

// 共享同一画风的解码任务，失败后允许重试。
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
  // 立绘各自持有动作引用，额外缓存只保留最近一套。
  stylePacks.clear();
  stylePacks.set(style, pack);
  return pack;
}
