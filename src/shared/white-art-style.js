// 配置页与主进程共用这份白衣画风清单，首项保留默认原画。
export const WHITE_ART_STYLES = Object.freeze(['original', 'pencil', 'papercut', 'wool', 'knit', 'enamel']);

// 兼容未设置画风的旧配置，拒绝清单外的资源目录。
export function normalizeWhiteArtStyle(id) {
  return WHITE_ART_STYLES.includes(id) ? id : 'original';
}

// 其他衣服使用原生绘制，穿回白衣再读取先前选择的画风。
export function whiteArtStyleFor(outfitId, styleId) {
  return outfitId === 'white' ? normalizeWhiteArtStyle(styleId) : 'original';
}

// 原版、彩铅、卡纸和羊毛毡的五款长刘海共用同一对眼部图层，齐刘海与另外两种材质单独取图。
export function whiteEyelidBase(style, hair) {
  if (['original', 'pencil', 'papercut', 'wool'].includes(style)
    && ['ponytail', 'twin-tails', 'side-braid', 'double-buns'].includes(hair)) return 'loose';
  return hair;
}
