import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SettingsStore, normalizeSettings } from '../src/core/settings.js';
import { DRAGON_HAIRSTYLES, DRAGON_OUTFITS } from '../src/shared/dragon-gear.js';
import { WHITE_ART_STYLES, whiteArtStyleFor, whiteEyelidBase } from '../src/shared/white-art-style.js';
import { loadWhiteEyeShape } from '../src/renderer/white-blink.js';

test('白衣画风兼容旧设置，换衣保留选择，重启保留发型和瞳色', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dg-white-art-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const store = new SettingsStore(directory);
  const legacy = { dragonHairstyleId: 'twin-tails', dragonEyeId: 'custom', dragonEyeColor: '#987654' };
  await fs.writeFile(store.file, JSON.stringify(legacy));
  assert.equal((await store.load()).whiteArtStyle, 'original');
  assert.deepEqual(JSON.parse(await fs.readFile(store.file, 'utf8')), legacy);
  for (const invalid of [null, '../custom', 'unknown', 1])
    assert.equal(normalizeSettings({ whiteArtStyle: invalid }).whiteArtStyle, 'original');
  assert.deepEqual(WHITE_ART_STYLES, ['original', 'pencil', 'papercut', 'wool', 'knit', 'enamel']);
  for (const style of WHITE_ART_STYLES) {
    assert.equal(normalizeSettings({ whiteArtStyle: style }).whiteArtStyle, style);
    for (const { id } of DRAGON_OUTFITS)
      assert.equal(whiteArtStyleFor(id, style), id === 'white' ? style : 'original');
  }
  await store.save((current) => ({ ...current, whiteArtStyle: 'enamel' }));
  await store.save((current) => ({ ...current, dragonOutfitId: 'pine-plaid' }));
  const saved = await new SettingsStore(directory).load();
  assert.equal(saved.whiteArtStyle, 'enamel');
  assert.equal(whiteArtStyleFor(saved.dragonOutfitId, saved.whiteArtStyle), 'original');
  assert.equal(saved.dragonHairstyleId, legacy.dragonHairstyleId);
  assert.equal(saved.dragonEyeColor, legacy.dragonEyeColor);
});

// 无需图像解码依赖，读取 VP8L 文件头即可检验尺寸、透明通道和文件完整长度。
async function verifyLayer(style, file, width, height) {
  const name = style + '/' + file + '.webp';
  const handle = await fs.open(new URL('../assets/characters/white-art/' + name, import.meta.url));
  try {
    const header = Buffer.alloc(25);
    assert.equal((await handle.read(header)).bytesRead, header.length, name);
    assert.equal(header.toString('ascii', 0, 4), 'RIFF', name);
    assert.equal(header.toString('ascii', 8, 16), 'WEBPVP8L', name);
    assert.equal(header[20], 0x2f, name);
    assert.equal(header.readUInt32LE(4) + 8, (await handle.stat()).size, name);
    const size = header.readUInt32LE(21);
    assert.deepEqual([(size & 0x3fff) + 1, ((size >>> 14) & 0x3fff) + 1, (size >>> 28) & 1], [width, height, 1], name);
  } finally {
    await handle.close();
  }
}

test('各画风包含每款发型的眼区、对应的双眼轮廓和实际使用的动作图层', async () => {
  for (const style of WHITE_ART_STYLES) {
    for (const { id: hair } of DRAGON_HAIRSTYLES) {
      if (style !== 'original') await verifyLayer(style, hair, 1330, 1182);
      // 五款前发相同的发型只共享四种材质的图层，保留其余独立眼睑。
      const base = whiteEyelidBase(style, hair);
      const independent = hair === 'straight-bangs' || style === 'knit' || style === 'enamel';
      assert.equal(base, independent ? hair : 'loose');
      await verifyLayer(style, base + '-blink', 1330, 1182);
      await verifyLayer(style, base + '-clean', 1330, 1182);
      const eyes = await loadWhiteEyeShape(style, hair);
      assert.equal(eyes.length, 2);
      for (const { open, closed } of eyes) {
        for (const stroke of [open, closed]) {
          assert.ok(stroke.length >= 2);
          for (const [i, point] of stroke.entries()) {
            assert.ok(point.every(Number.isFinite));
            if (i) assert.ok(point[0] > stroke[i - 1][0], style + '/' + hair);
          }
        }
      }
    }
    if (style === 'original') continue;
    const perHair = style === 'knit' || style === 'enamel';
    if (!perHair) await verifyLayer(style, 'straight-bangs-forelock', 1330, 1182);
    await verifyLayer(style, 'prayer-eyes', 1436, 273 * (perHair ? DRAGON_HAIRSTYLES.length : 2));
    await verifyLayer(style, 'expressions', 700, 984 * (perHair ? DRAGON_HAIRSTYLES.length : 1));
    await verifyLayer(style, 'prayer-hands', 1330, 1182);
    await verifyLayer(style, 'sad', 1330, 1182);
    await verifyLayer(style, 'plate', 636, 298);
    await verifyLayer(style, 'bottle', 168, 318);
  }
});
