#!/usr/bin/env node
/**
 * Records a ~35s walkthrough of 潮風小港 (time, weather, camera, cat petting) as WebM.
 *   node scripts/record-demo.mjs [--base http://127.0.0.1:4173/]
 * Convert with ffmpeg (see README) or run scripts/record-demo.mjs --convert.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const opts = {};
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  opts[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
}
const base = String(opts.base ?? 'http://127.0.0.1:4173/');
const rawDir = path.resolve('docs/video/_tmp');
const finalDir = path.resolve('docs/video');
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(finalDir, { recursive: true });

if (opts.convert) {
  const raw = path.join(finalDir, 'shiokaze-harbor-demo.webm');
  const out = path.join(finalDir, 'shiokaze-harbor-demo.mp4');
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-y', '-i', raw, '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', out], { stdio: 'inherit' });
  console.log('converted →', out);
  process.exit(0);
}

const exeCandidates = [
  path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const executablePath = exeCandidates.find((p) => fs.existsSync(p));
if (!executablePath) throw new Error('No Chromium found');

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio'],
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir: rawDir, size: { width: 1600, height: 900 } },
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base}?ui=1&time=17.35&weather=clear&cam=overview&auto=1&autoWeather=0`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__HARBOR_READY__ === true', null, { timeout: 90000 });
await page.waitForFunction(() => {
  const l = document.getElementById('loader');
  if (!l) return true;
  const cs = getComputedStyle(l);
  return l.classList.contains('is-hidden') && (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.03);
}, null, { timeout: 12000 }).catch(() => {});
const wait = (ms) => page.waitForTimeout(ms);
const t0 = Date.now();
const mark = (label) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), 's ', label);

mark('golden overview, auto time');
await wait(4200);

await page.locator('.cam-pill[data-cam="pier"]').click();
mark('→ pier cam (fly)');
await wait(3900);

await page.locator('.weather-pill[data-weather="rain"]').click();
mark('→ rain');
await wait(2400);
await page.evaluate(() => window.__harbor.triggerLightning(0));
await wait(1700);
await page.evaluate(() => window.__harbor.triggerLightning(0));
await wait(1600);

await page.locator('.cam-pill[data-cam="lighthouse"]').click();
mark('→ lighthouse cam');
await wait(3800);

await page.locator('.tiny-btn[data-time="12.2"]').click();
await page.locator('.weather-pill[data-weather="snow"]').click();
mark('→ snow noon from lighthouse');
await wait(4400);

await page.locator('.cam-pill[data-cam="cat"]').click();
mark('→ cat cam');
await wait(2900);
await page.evaluate(() => window.__harbor.pet('hero'));
mark('pet cat');
await wait(2600);

await page.locator('.tiny-btn[data-time="6.15"]').click();
await page.locator('.weather-pill[data-weather="fog"]').click();
await page.locator('.cam-pill[data-cam="overview"]').click();
mark('→ dawn fog overview');
await wait(4600);

await page.locator('.weather-pill[data-weather="clear"]').click();
await page.locator('.tiny-btn[data-time="21.4"]').click();
mark('→ clear night');
await wait(4400);

await page.locator('#btn-hide').click();
mark('hide UI (wallpaper)');
await wait(1800);

await page.locator('.show-ui').click();
mark('show UI');
await wait(1500);

const video = page.video();
await page.close();
await ctx.close();
await browser.close();
const rawPath = await video.path();
const dest = path.join(finalDir, 'shiokaze-harbor-demo.webm');
fs.copyFileSync(rawPath, dest);
fs.rmSync(rawDir, { recursive: true, force: true });
console.log('saved', dest, 'errors:', errors.length ? errors.slice(0, 5) : 'none');
