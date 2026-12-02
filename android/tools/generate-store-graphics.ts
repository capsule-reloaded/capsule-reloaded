// The Play Store graphics, from the artwork of tools/brand (the same drawings as the app's launcher icon and banner,
// tools/make-app-icons.ts), rasterised by Chrome:
//   publishing/store-assets/icon-512.png                 app icon (tools/brand/app-icon.svg)
//   publishing/store-assets/tv-banner-1280x720.png       Android TV banner (tools/brand/tv-banner.svg)
//   publishing/store-assets/feature-graphic-1024x500.png the banner, filling 1024 x 500 (top and bottom cut)
// Run from the repository:  node android/tools/generate-store-graphics.ts
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const android = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(android, '..');
const outputs = [
  ['tools/brand/app-icon.svg', 512, 512, 'publishing/store-assets/icon-512.png'],
  ['tools/brand/tv-banner.svg', 1280, 720, 'publishing/store-assets/tv-banner-1280x720.png'],
  ['tools/brand/tv-banner.svg', 1024, 500, 'publishing/store-assets/feature-graphic-1024x500.png'],
] as const;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
for (const [source, width, height, out] of outputs) {
  const svg = readFileSync(join(repo, source), 'utf8').replace(
    '<svg ',
    `<svg width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" `,
  );
  const file = join(android, out);
  mkdirSync(dirname(file), { recursive: true });
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
  // the icon keeps its transparent corners; Play shows it on its own background
  await page.screenshot({ path: file, omitBackground: source.includes('icon'), clip: { x: 0, y: 0, width, height } });
  console.log(out);
}
await browser.close();
