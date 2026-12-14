#!/usr/bin/env node
/**
 * Final showcase gallery for 潮風小港.
 *   node scripts/capture.mjs [--base http://127.0.0.1:5173/] [--out docs/screenshots]
 * Requires the dev server (pnpm dev) or preview server to be running.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const argv = process.argv.slice(2);
const opts = {};
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  opts[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
}
const base = String(opts.base ?? 'http://127.0.0.1:5173/');
const outDir = path.resolve(String(opts.out ?? 'docs/screenshots'));
fs.mkdirSync(outDir, { recursive: true });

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
const errors = [];
async function newPage(ui, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}?ui=${ui ? 1 : 0}${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.__HARBOR_READY__ === true', null, { timeout: 90000 });
  await page.waitForFunction(
    () => {
      const l = document.getElementById('loader');
      if (!l) return true;
      const cs = getComputedStyle(l);
      return l.classList.contains('is-hidden') && (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.03);
    },
    null,
    { timeout: 12000 },
  ).catch(() => {});
  await page.waitForTimeout(900);
  return { ctx, page };
}

const save = async (page, name) => {
  await page.screenshot({ path: path.join(outDir, name) });
  console.log('  ✓', name);
};

/* ---------------- clean shots ---------------- */
let { ctx, page } = await newPage(false, '&instant=1&time=17.5&weather=clear&cam=overview');
const cleanShots = [
  ['01-harbor-sunset.png', { time: 18.35, weather: 'clear', cam: 'overview' }, 1300],
  ['02-harbor-golden.png', { time: 17.5, weather: 'clear', cam: 'overview' }, 1300],
  ['03-harbor-day.png', { time: 12.2, weather: 'clear', cam: 'overview' }, 1300],
  ['04-harbor-night.png', { time: 22.0, weather: 'clear', cam: 'overview' }, 1400],
  ['05-harbor-snow.png', { time: 12.2, weather: 'snow', cam: 'overview' }, 1500],
  ['06-harbor-fog.png', { time: 6.8, weather: 'fog', cam: 'overview' }, 1400],
  ['08-pier-golden.png', { time: 17.5, weather: 'clear', cam: 'pier' }, 1200],
  ['09-pier-rain.png', { time: 18.4, weather: 'rain', cam: 'pier' }, 1600],
  ['10-cat-closeup.png', { time: 17.55, weather: 'clear', cam: 'cat' }, 1800],
  ['11-cat-snow.png', { time: 12.2, weather: 'snow', cam: 'cat' }, 1800],
  ['12-boat-golden.png', { time: 17.55, weather: 'clear', cam: 'boat' }, 1200],
  ['13-lighthouse-night.png', { time: 21.0, weather: 'clear', cam: 'lighthouse' }, 1400],
  ['14-town-day.png', { time: 16.8, weather: 'clear', cam: 'town' }, 1200],
  ['15-sea-sunset.png', { time: 18.2, weather: 'clear', cam: 'sea' }, 1400],
  ['16-sea-night.png', { time: 22.0, weather: 'clear', cam: 'sea' }, 1400],
];
// lightning at night rain
await page.evaluate(() => window.__harbor.setView({ time: 21.2, weather: 'rain', cam: 'overview', instant: true }));
await page.waitForTimeout(1700);
await page.evaluate(() => {
  window.__lt = setInterval(() => window.__harbor.weather.triggerLightning(0), 180);
});
await page.waitForTimeout(200);
await save(page, '07-harbor-rain-lightning.png');
await page.evaluate(() => clearInterval(window.__lt));
console.log('saved rain-lightning');

for (const [name, view, wait] of cleanShots) {
  await page.evaluate((v) => window.__harbor.setView({ ...v, instant: true }), view);
  await page.waitForTimeout(wait);
  await save(page, name);
}

// breakwater detail (custom camera)
await page.evaluate(() => {
  window.__harbor.setView({ time: 17.5, weather: 'clear', instant: true });
  window.__harbor.setCam('overview', true);
  window.__harbor.setCamera([9, 7.5, 28], [39, 3.2, 7], 40);
});
await page.waitForTimeout(1200);
await save(page, '17-breakwater.png');

await ctx.close();

/* ---------------- UI shots ---------------- */
({ ctx, page } = await newPage(true, '&time=17.4&weather=clear&cam=overview&auto=1&autoWeather=0'));
await page.waitForTimeout(1500);
await save(page, '20-ui-hero.png');

await page.locator('.weather-pill[data-weather="rain"]').click();
await page.waitForTimeout(2700);
await save(page, '21-ui-rain.png');

await page.locator('.cam-pill[data-cam="cat"]').click();
await page.waitForTimeout(2800);
await page.evaluate(() => window.__harbor.pet('hero'));
await page.waitForTimeout(430);
await save(page, '22-ui-cat-pet.png');

await page.locator('.weather-pill[data-weather="snow"]').click();
await page.locator('.cam-pill[data-cam="overview"]').click();
await page.locator('.tiny-btn[data-time="12.2"]').click();
await page.waitForTimeout(3500);
await save(page, '23-ui-snow-noon.png');

await page.locator('#btn-help').click();
await page.waitForTimeout(600);
await save(page, '24-ui-guide.png');
await page.locator('#btn-help-close').click();
await ctx.close();

/* ---------------- mobile shot ---------------- */
{
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mctx.newPage();
  await mp.goto(`${base}?ui=1&time=17.4&weather=clear&cam=overview&auto=1&autoWeather=0`, { waitUntil: 'domcontentloaded' });
  await mp.waitForFunction('window.__HARBOR_READY__ === true', null, { timeout: 90000 });
  await mp.waitForTimeout(2600);
  await mp.screenshot({ path: path.join(outDir, '25-mobile.png') });
  console.log('  ✓ 25-mobile.png');
  await mctx.close();
}

await browser.close();
if (errors.length) {
  console.log('console errors:', errors.slice(0, 10));
  process.exitCode = 2;
} else {
  console.log('done — no console errors.');
}
