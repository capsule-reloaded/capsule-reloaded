// Rasterises the artwork of tools/brand into the page's icons, the favicon, and the TV app's launcher icon and
// banner (Chrome via Playwright).
//   node tools/make-app-icons.ts
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const outputs = [
  ['tools/brand/app-icon.svg', 512, 512, 'public/icons/icon-512.png'],
  ['tools/brand/app-icon.svg', 192, 192, 'public/icons/icon-192.png'],
  ['tools/brand/app-icon.svg', 64, 64, 'public/favicon.png'],
  ['tools/brand/app-icon.svg', 192, 192, 'android/app/src/main/res/drawable-xxxhdpi/ic_launcher.png'],
  ['tools/brand/tv-banner.svg', 320, 180, 'android/app/src/main/res/drawable-xhdpi/tv_banner.png'],
] as const;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
for (const [source, width, height, out] of outputs) {
  const svg = readFileSync(source, 'utf8');
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${width}" height="${height}" `)}</body></html>`);
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width, height } });
  console.log(out);
}
await browser.close();
