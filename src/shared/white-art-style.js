export const WHITE_ART_STYLES = Object.freeze(['original', 'pencil', 'papercut', 'wool', 'knit', 'enamel']);

export function normalizeWhiteArtStyle(id) {
  return WHITE_ART_STYLES.includes(id) ? id : 'original';
}

// 其他衣服使用原生绘制，穿回白衣再读取先前选择的画风。
export function whiteArtStyleFor(outfitId, styleId) {
  return outfitId === 'white' ? normalizeWhiteArtStyle(styleId) : 'original';
}
