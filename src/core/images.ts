import { PNG } from 'pngjs';

const VIEWER_TOOLBAR_PX = 60;

/** Lines of text switch between light and dark many times; a blank page or an empty viewer only at its edges. */
export function isPrintedPage(image: PNG): boolean {
  let linesWithText = 0;
  for (let y = VIEWER_TOOLBAR_PX; y < image.height; y++) {
    let switches = 0;
    let last = -1;
    for (let x = Math.floor(image.width / 3); x < image.width; x++) { // the page previews are on the left
      const i = (y * image.width + x) * 4;
      const light = Math.floor((image.data[i] + image.data[i + 1] + image.data[i + 2]) / 3);
      if (last < 0 || Math.abs(light - last) > 80) {
        switches++;
        last = light;
      }
    }
    if (switches >= 8) {
      linesWithText++;
    }
  }
  return linesWithText >= 20;
}

/** A part of a picture. */
export function crop(image: PNG, x: number, y: number, width: number, height: number): PNG {
  const part = new PNG({ width, height });
  PNG.bitblt(image, part, x, y, width, height, 0, 0);
  return part;
}

/** How many different colours a picture has (every 4th pixel each way): an empty box has only a few. */
export function colours(png: Buffer): number {
  const image = PNG.sync.read(png);
  const seen = new Set<number>();
  for (let y = 0; y < image.height; y += 4) {
    for (let x = 0; x < image.width; x += 4) {
      const i = (y * image.width + x) * 4;
      seen.add((image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2]);
    }
  }
  return seen.size;
}
