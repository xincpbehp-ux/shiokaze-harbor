import { chromium } from 'playwright-core';
import fs from 'node:fs';
const exe = '/Users/sayuri/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const b = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist','--enable-webgl','--mute-audio'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
const errs = [];
p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
p.on('pageerror', e => errs.push('pageerror: ' + e.message));
const out = '/tmp/shio-tests/';
fs.mkdirSync(out, { recursive: true });
const state = () => p.evaluate(() => { const h = window.__harbor; return { ...h.getInfo(), flash: h.weather?.flash }; });
await p.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction('window.__HARBOR_READY__ === true', null, { timeout: 60000 });
await p.waitForTimeout(2200);
const s0 = await state();
console.log('initial:', JSON.stringify({ t: s0.time, w: s0.weather, autoT: s0.autoTime, autoW: s0.autoWeather, cam: s0.cam }));
await p.waitForTimeout(1800);
const s1 = await state();
console.log('after 1.8s auto:', JSON.stringify({ t: s1.time, autoT: s1.autoTime }));

// --- weather chip: rain ---
await p.locator('.weather-pill[data-weather="rain"]').click();
await p.waitForTimeout(2600);
const s2 = await state();
console.log('after rain click:', JSON.stringify({ w: s2.weather, autoW: s2.autoWeather, time: s2.time }));
// lightning
await p.evaluate(() => window.__harbor.weather.triggerLightning(0));
await p.waitForTimeout(90);
const s3 = await state();
console.log('lightning flash:', s3.flash);
await p.screenshot({ path: out + 'ui-rain.png' });
await p.waitForTimeout(1000);

// --- camera button: cat ---
await p.locator('.cam-pill[data-cam="cat"]').click();
await p.waitForTimeout(2800);
const s4 = await state();
console.log('after cam click:', JSON.stringify({ cam: s4.cam, calls: s4.calls }));
await p.screenshot({ path: out + 'ui-cat.png' });

// --- pet via canvas click at projected cat head ---
const head = await p.evaluate(() => {
  const h = window.__harbor;
  const v = new (h.scene.constructor.prototype.constructor === Object ? Object : Object)();
  return null;
});
// simulate pet API + click at screen center-ish
await p.evaluate(() => window.__harbor.pet('hero'));
await p.waitForTimeout(420);
await p.screenshot({ path: out + 'ui-cat-pet.png' });

// --- play/pause ---
const paused = await p.evaluate(() => { document.getElementById('btn-play').click(); return window.__harbor.getInfo().autoTime; });
console.log('after play click autoTime:', paused);
await p.evaluate(() => document.getElementById('btn-play').click());

// --- help modal ---
await p.locator('#btn-help').click();
await p.waitForTimeout(500);
await p.screenshot({ path: out + 'ui-help.png' });
const modalOpen = await p.evaluate(() => document.getElementById('help-modal').classList.contains('is-open'));
console.log('help modal open:', modalOpen);
await p.locator('#btn-help-close').click();
await p.waitForTimeout(350);

// --- hide UI via H key, restore ---
await p.keyboard.press('h');
await p.waitForTimeout(700);
const hidden = await p.evaluate(() => ({ ui: document.getElementById('ui').classList.contains('is-hidden'), showBtn: getComputedStyle(document.querySelector('.show-ui')).display }));
console.log('after H:', JSON.stringify(hidden));
await p.keyboard.press('h');
await p.waitForTimeout(500);
const shown = await p.evaluate(() => ({ ui: document.getElementById('ui').classList.contains('is-hidden'), showBtn: getComputedStyle(document.querySelector('.show-ui')).display }));
console.log('after H again:', JSON.stringify(shown));
await p.screenshot({ path: out + 'ui-back.png' });

// --- camera drag orbit works ---
const before = await p.evaluate(() => window.__harbor.camera.position.toArray().map(n => +n.toFixed(2)));
await p.mouse.move(800, 420);
await p.mouse.down();
await p.mouse.move(980, 450, { steps: 12 });
await p.mouse.up();
await p.waitForTimeout(700);
const after = await p.evaluate(() => ({ pos: window.__harbor.camera.position.toArray().map(n => +n.toFixed(2)), cam: window.__harbor.getInfo().cam }));
console.log('orbit:', JSON.stringify(before), '→', JSON.stringify(after));

// --- weather keyboard + auto-weather toggle ---
await p.locator('#btn-auto-weather').click();
await p.waitForTimeout(300);
console.log('autoWeather after click:', (await state()).autoWeather);
await p.keyboard.press('q');
await p.waitForTimeout(300);
console.log('weather after Q:', (await state()).weather, 'autoW:', (await state()).autoWeather);

// --- slider input ---
await p.locator('#time-slider').evaluate((el) => { el.value = '12.3'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
await p.waitForTimeout(1400);
const s5 = await state();
console.log('after slider:', JSON.stringify({ time: s5.time, autoT: s5.autoTime }));
await p.screenshot({ path: out + 'ui-noon-rain.png' });

console.log('ERRORS:', errs.length ? errs.slice(0, 10) : 'none');
await b.close();
