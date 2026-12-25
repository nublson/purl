/**
 * The aspect ratio of image and video files with no stored size, learned
 * when they load and kept for the page's life: a card drawn again starts at
 * its real shape instead of 16:10, which would push the cards below it.
 * Written only from load handlers, so never on the server, where this map
 * would be shared between users.
 */
const ratios = new Map<string, string>();

export function rememberMediaRatio(src: string, ratio: string): void {
  ratios.set(src, ratio);
}

export function rememberedMediaRatio(src: string | null): string | null {
  return src === null ? null : (ratios.get(src) ?? null);
}
