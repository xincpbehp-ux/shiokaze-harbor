#!/usr/bin/env node
/**
 * Screenshot helper for 潮風小港.
 *
 * Usage:
 *   node scripts/shot.mjs --out docs/screenshots/_tmp/overview.png \
 *     --time 17.8 --weather clear --cam overview --ui 0
 *
 * Options:
 *   --out <path>         output PNG path (required)
 *   --base <url>         dev/preview URL (default http://127.0.0.1:5173/)
 *   --time <0..24>       time of day (default 17.8)
 *   --weather <key>      clear|cloudy|rain|snow|fog (default clear)
 *   --cam <key>          overview|pier|boat|lighthouse|cat|town|sea (default overview)
 *   --ui <0|1>           show UI overlay (default 0 for clean shots)
 *   --width/--height     viewport (default 1600x900)
 *   --dpr <n>            device scale factor (default 1)
 *   --wait <ms>          settle time after ready (default 1300; particle systems need a moment)
 *   --eval <js>          evaluate JS after ready (e.g. "window.__harbor.weather.triggerLightning(0)")
 *   --after <ms>         extra wait after --eval (default 0)
 *   --pos x,y,z --target x,y,z --fov n   custom camera shot
 *   --full               full-page screenshot
 *   --quiet              less logging
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const HOME = os.homedir();
const CANDIDATES = [
  path.join(HOME, 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

function findChromium() {
  for (const p of CANDIDATES) if (fs.existsSync(p)) return p;
  return undefined;
}

const argv = process.argv.slice(2);
const opts = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const key = a.slice(2);
  if (key === 'full' || key === 'quiet' || key === 'live') {
    opts[key] = true;
    continue;
  }
  const val = argv[i + 1];
  if (val === undefined || val.startsWith('--')) {
    opts[key] = true;
  } else {
    opts[key] = val;
    i++;
  }
}

if (opts.help) {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace('/**', ''));
  process.exit(0);
}
if (!opts.out) {
  console.error('Missing --out <path>. Try --help.');
  process.exit(1);
}

const base = String(opts.base ?? 'http://127.0.0.1:5173/');
const width = Number(opts.width ?? 1600);
const height = Number(opts.height ?? 900);
const dpr = Number(opts.dpr ?? 1);
const wait = Number(opts.wait ?? 1300);
const after = Number(opts.after ?? 0);
const wantUI = opts.ui === undefined ? false : String(opts.ui) === '1';
const time = opts.time !== undefined ? String(opts.time) : '17.8';
const weather = String(opts.weather ?? 'clear');
const cam = String(opts.cam ?? 'overview');

const params = new URLSearchParams();
params.set('time', time);
params.set('weather', weather);
params.set('cam', cam);
params.set('ui', wantUI ? '1' : '0');
if (opts.live) {
  params.set('auto', '1');
  params.set('autoWeather', '0');
} else {
  params.set('instant', '1');
}
if (opts['noanim']) params.set('anim', '0');
const url = `${base}${base.includes('?') ? '&' : '?'}${params.toString()}`;

const outPath = path.resolve(opts.out);
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const executablePath = findChromium();
if (!executablePath) {
  console.error('No Chromium executable found. Checked:\n' + CANDIDATES.join('\n'));
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio'],
});
const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
const page = await ctx.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

const t0 = Date.now();
try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__HARBOR_READY__ === true', null, { timeout: 90000 });
  const readyMs = Date.now() - t0;
  // wait for the loading veil to finish fading out before capturing
  await page
    .waitForFunction(
      () => {
        const l = document.getElementById('loader');
        if (!l) return true;
        const cs = getComputedStyle(l);
        return l.classList.contains('is-hidden') && (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.03);
      },
      null,
      { timeout: 12000 },
    )
    .catch(() => {});
  await page.waitForTimeout(wait);

  if (opts.eval) {
    await page.evaluate(String(opts.eval));
    if (after > 0) await page.waitForTimeout(after);
  }
  if (opts.pos && opts.target) {
    const pos = String(opts.pos).split(',').map(Number);
    const target = String(opts.target).split(',').map(Number);
    const fov = opts.fov !== undefined ? Number(opts.fov) : undefined;
    await page.evaluate(([p, t, f]) => {
      window.__harbor.setCamera(p, t, f);
    }, [pos, target, fov]);
    await page.waitForTimeout(Math.max(500, wait * 0.5));
  }

  await page.screenshot({ path: outPath, fullPage: !!opts.full });
  const info = await page.evaluate(() => {
    const h = window.__harbor;
    if (!h) return null;
    return h.getInfo ? h.getInfo() : null;
  });
  if (!opts.quiet) {
    console.log(`shot → ${path.relative(process.cwd(), outPath)} (${width}x${height}, ready ${readyMs}ms)`);
    if (info) console.log('info:', JSON.stringify(info));
    if (errors.length) {
      console.log(`console errors (${errors.length}):`);
      for (const e of errors.slice(0, 12)) console.log('  ' + e);
    }
  }
  if (errors.length) process.exitCode = 2;
} catch (err) {
  console.error('SHOT FAILED:', err?.message || err);
  if (errors.length) {
    console.error('page errors:');
    for (const e of errors.slice(0, 20)) console.error('  ' + e);
  }
  try {
    await page.screenshot({ path: outPath.replace(/\.png$/, '-error.png') });
  } catch {}
  process.exitCode = 1;
} finally {
  await browser.close();
}
