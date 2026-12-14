/**
 * HarborUI — the washi-paper interface overlay for 潮風小港.
 *
 * Owns the DOM inside #ui (masthead, almanac, control deck, toast, help modal),
 * plus a tiny "show UI" pill that appears when the interface is hidden with H.
 * All world/state changes are delegated through UiCallbacks to main.ts.
 */
import type { Environment, WeatherKey } from '../core/env';
import { CAM_ORDER, CAM_PRESETS, type CamKey } from '../core/camera';
import { clamp } from '../core/utils';

export interface UiCallbacks {
  setTime(hours: number, opts?: { pauseAuto?: boolean }): void;
  setWeather(key: WeatherKey): void;
  toggleAuto(): void;
  toggleAutoWeather(): void;
  setCam(key: CamKey): void;
  triggerLightning(): void;
}

export interface UiState {
  time: number;
  env: Environment;
  weather: WeatherKey;
  autoTime: boolean;
  autoWeather: boolean;
  cam: CamKey | null;
}

const WEATHER_ORDER: WeatherKey[] = ['clear', 'cloudy', 'rain', 'snow', 'fog'];
const WEATHER_ZH: Record<WeatherKey, string> = {
  clear: '晴',
  cloudy: '多云',
  rain: '雨',
  snow: '雪',
  fog: '雾',
};
const WEATHER_JP: Record<WeatherKey, string> = {
  clear: '晴れ',
  cloudy: '曇り',
  rain: '雨',
  snow: '雪',
  fog: '霧',
};
const WEATHER_POEM: Record<WeatherKey, string> = {
  clear: '海风正好，云被夕阳染成蜜糖色。',
  cloudy: '云层压低了远山，渔港安静下来。',
  rain: '雨脚落在海面，灯塔把光揉进潮声里。',
  snow: '细雪无声，渔港像被谁轻轻按下了暂停。',
  fog: '海雾漫上栈桥，远处的灯只剩一团暖黄。',
};
const PHASE_ZH: Record<string, string> = {
  深夜: '深夜',
  夜明け: '拂晓',
  朝: '清晨',
  午前: '上午',
  真昼: '正午',
  午後: '午后',
  夕方: '傍晚',
  夕焼け: '日落',
  宵の口: '暮色',
  夜: '夜晚',
};
const CAM_ZH: Record<CamKey, string> = {
  overview: '全景',
  pier: '栈桥',
  boat: '渔船',
  lighthouse: '灯塔',
  cat: '小猫',
  town: '街市',
  sea: '海面',
};
const TIME_CHIPS: { label: string; time: number; title: string }[] = [
  { label: '晨', time: 6.15, title: '朝凪 · 清晨' },
  { label: '昼', time: 12.2, title: '晴昼 · 正午' },
  { label: '暮', time: 18.15, title: '暮色 · 黄昏' },
  { label: '夜', time: 21.4, title: '夜灯 · 夜晚' },
];
const WEATHER_KEYS: Record<string, WeatherKey> = { q: 'clear', w: 'cloudy', e: 'rain', r: 'snow', t: 'fog' };

/* ------------------------------------------------------------------ */
/* Inline SVG icons (currentColor, 24×24 stroke style)                 */
/* ------------------------------------------------------------------ */
const svg = (body: string, extra = ''): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${extra}>${body}</svg>`;

const ICON = {
  sun: svg(
    '<circle cx="12" cy="12" r="4.1"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.35 5.35l1.56 1.56M17.09 17.09l1.56 1.56M18.65 5.35l-1.56 1.56M6.91 17.09l-1.56 1.56"/>',
  ),
  cloud: svg(
    '<path d="M7.2 18.2h9.9a3.7 3.7 0 0 0 .55-7.36A5.4 5.4 0 0 0 6.9 9.9a4.4 4.4 0 0 0 .3 8.3Z"/>',
  ),
  cloudy: svg(
    '<path d="M8 8.2a4 4 0 0 1 7.2-1.5"/><path d="M6.9 18.5h9.6a3.5 3.5 0 0 0 .5-6.96A5 5 0 0 0 7.2 10.6a4.2 4.2 0 0 0-.3 7.9Z"/>',
  ),
  rain: svg(
    '<path d="M7.2 15.2h9.7a3.6 3.6 0 0 0 .5-7.16A5.2 5.2 0 0 0 7 7.4a4.2 4.2 0 0 0 .2 7.8Z"/><path d="M8.6 18.2l-.8 2.3M12.2 18.2l-.8 2.3M15.8 18.2l-.8 2.3"/>',
  ),
  snow: svg(
    '<path d="M12 3.2v17.6M4.4 7.6l15.2 8.8M19.6 7.6L4.4 16.4"/><path d="M9.8 4.7 12 6.6l2.2-1.9M9.8 19.3 12 17.4l2.2 1.9M5.1 10.6l2.8-.3-.9-2.7M18.9 13.4l-2.8.3.9 2.7M18.9 10.6l-2.8-.3.9-2.7M5.1 13.4l2.8.3-.9 2.7"/>',
  ),
  fog: svg(
    '<path d="M4 8.4h11.5a2.8 2.8 0 1 0-2.7-3.5M3.4 12.4h15.2M5.2 16.4h13.4a2.4 2.4 0 1 1-2.2 3.1"/>',
  ),
  play: svg('<path d="M8.2 5.4v13.2L19 12 8.2 5.4Z" fill="currentColor" stroke="none"/>'),
  pause: svg('<rect x="7" y="5.2" width="3.7" height="13.6" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.3" y="5.2" width="3.7" height="13.6" rx="1.2" fill="currentColor" stroke="none"/>'),
  eyeOff: svg(
    '<path d="M3 3l18 18M10.6 6.3A9.5 9.5 0 0 1 12 6.2c5 0 8.6 4.2 9.6 5.8-.4.7-1.3 2-2.6 3.2M6.4 7.6C4.5 9 3.5 10.8 2.4 12c1 1.6 4.6 5.8 9.6 5.8 1.5 0 2.9-.4 4.2-1M9.9 9.8a3 3 0 0 0 4.2 4.3"/>',
  ),
  eye: svg(
    '<path d="M2.4 12C3.4 10.4 7 6.2 12 6.2S20.6 10.4 21.6 12c-1 1.6-4.6 5.8-9.6 5.8S3.4 13.6 2.4 12Z"/><circle cx="12" cy="12" r="3"/>',
  ),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 2M12 16.8h.01"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  auto: svg(
    '<path d="M20 11a8 8 0 0 0-14.2-4.2L4 8.6M4 4.4v4.4h4.4M4 13a8 8 0 0 0 14.2 4.2L20 15.4M20 19.6v-4.4h-4.4"/>',
  ),
  bolt: svg('<path d="M13.2 2.8 4.8 13.6h5.6l-1.2 7.6 8.8-11h-5.8l1-7.4Z"/>'),
  wave: svg('<path d="M2.6 9.2c2.2 0 2.2-1.8 4.4-1.8s2.2 1.8 4.4 1.8 2.2-1.8 4.4-1.8 2.2 1.8 4.4 1.8M2.6 14.6c2.2 0 2.2-1.8 4.4-1.8s2.2 1.8 4.4 1.8 2.2-1.8 4.4-1.8 2.2 1.8 4.4 1.8"/>'),
};

const WEATHER_ICON: Record<WeatherKey, string> = {
  clear: ICON.sun,
  cloudy: ICON.cloudy,
  rain: ICON.rain,
  snow: ICON.snow,
  fog: ICON.fog,
};

function fmtClock(h: number): string {
  const t = ((h % 24) + 24) % 24;
  const hh = Math.floor(t);
  const mm = Math.floor((t - hh) * 60 + 1e-6);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export class HarborUI {
  private cb: UiCallbacks;
  private root: HTMLElement;
  private loader: HTMLElement | null;
  private showBtn: HTMLButtonElement;
  private toastEl: HTMLElement;
  private modal: HTMLElement;
  private toastTimer = 0;
  private hidden = false;
  private cleanMode = false;

  private el: {
    clock: HTMLElement;
    clockPhase: HTMLElement;
    phaseJp: HTMLElement;
    phaseEn: HTMLElement;
    metaWeather: HTMLElement;
    autoState: HTMLElement;
    liveDot: HTMLElement;
    slider: HTMLInputElement;
    playBtn: HTMLButtonElement;
    autoWeatherBtn: HTMLButtonElement;
    almanacIcon: HTMLElement;
    timeChips: HTMLButtonElement[];
    weatherPills: HTMLButtonElement[];
    camPills: HTMLButtonElement[];
  };

  private lastClock = '';
  private lastPhase = '';
  private lastMeta = '';
  private lastAuto = '';
  private lastWeather: WeatherKey | null = null;
  private lastCam: string = '__none__';
  private lastAutoWeather: boolean | null = null;
  private lastChip = -1;
  private scrubbing = false;

  constructor(cb: UiCallbacks) {
    this.cb = cb;
    this.root = document.getElementById('ui')!;
    this.loader = document.getElementById('loader');
    this.root.innerHTML = this.template();

    // Show-UI pill lives outside #ui so it can appear while the interface is hidden.
    this.showBtn = document.createElement('button');
    this.showBtn.className = 'show-ui';
    this.showBtn.type = 'button';
    this.showBtn.innerHTML = `${ICON.eye}<span>显示界面</span><kbd style="font-size:9px;opacity:.55;margin-left:2px">H</kbd>`;
    this.showBtn.setAttribute('aria-label', '显示界面');
    document.body.appendChild(this.showBtn);

    this.toastEl = this.root.querySelector('#toast')!;
    this.modal = this.root.querySelector('#help-modal')!;

    this.el = {
      clock: this.root.querySelector('#clock-num')!,
      clockPhase: this.root.querySelector('#clock-phase')!,
      phaseJp: this.root.querySelector('#almanac-phase-jp')!,
      phaseEn: this.root.querySelector('#almanac-phase-en')!,
      metaWeather: this.root.querySelector('#almanac-meta-weather')!,
      autoState: this.root.querySelector('#auto-state')!,
      liveDot: this.root.querySelector('#live-dot')!,
      slider: this.root.querySelector('#time-slider') as HTMLInputElement,
      playBtn: this.root.querySelector('#btn-play') as HTMLButtonElement,
      autoWeatherBtn: this.root.querySelector('#btn-auto-weather') as HTMLButtonElement,
      almanacIcon: this.root.querySelector('#almanac-icon')!,
      timeChips: Array.from(this.root.querySelectorAll<HTMLButtonElement>('.tiny-btn[data-time]')),
      weatherPills: Array.from(this.root.querySelectorAll<HTMLButtonElement>('.weather-pill')),
      camPills: Array.from(this.root.querySelectorAll<HTMLButtonElement>('.cam-pill')),
    };

    this.bind();
  }

  private template(): string {
    const weatherPills = WEATHER_ORDER.map(
      (k) => `
        <button class="weather-pill" type="button" data-weather="${k}" title="${WEATHER_ZH[k]} · ${WEATHER_JP[k]} — ${WEATHER_POEM[k]}" aria-label="${WEATHER_ZH[k]}">
          ${WEATHER_ICON[k]}<span>${WEATHER_ZH[k]}</span>
        </button>`,
    ).join('');
    const camPills = CAM_ORDER.map((k, i) => {
      const idx = String(i + 1).padStart(2, '0');
      return `<button class="cam-pill" type="button" data-cam="${k}" title="${CAM_PRESETS[k].labelEn}"><span class="idx">${idx}</span><span>${CAM_ZH[k]}</span></button>`;
    }).join('');
    const timeChips = TIME_CHIPS.map(
      (c) => `<button class="tiny-btn" type="button" data-time="${c.time}" title="${c.title}"><span>${c.label}</span><small>${fmtClock(c.time)}</small></button>`,
    ).join('');

    return `
      <header class="brand washi">
        <div class="hanko" aria-hidden="true">汐</div>
        <div class="brand-text">
          <div class="brand-kicker">三渲二 · 日本小漁港</div>
          <h1>潮風小港</h1>
          <div class="brand-sub"><span class="en">SHIOKAZE HARBOR</span><span class="dot"></span><span class="jp">潮風の港</span></div>
          <div class="brand-poem">海風、灯り、猫のしっぽ。</div>
          <div class="brand-hint"><span>拖动环视</span><span class="hsep">·</span><span>滚轮缩放</span><span class="hsep">·</span><span>轻点小猫</span><span class="hsep">·</span><kbd>H</kbd><span>隐藏界面</span></div>
        </div>
      </header>

      <div class="top-right">
        <div class="almanac washi">
          <div class="almanac-icon" id="almanac-icon">${ICON.sun}</div>
          <div class="almanac-text">
            <div class="almanac-phase"><span class="jp" id="almanac-phase-jp">夕焼け</span><span class="en" id="almanac-phase-en">Sunset</span></div>
            <div class="almanac-meta">
              <span id="almanac-meta-weather">晴 · 24°C</span>
              <span class="sep"></span>
              <span><i class="live-dot" id="live-dot"></i><span id="auto-state">自动流转中</span></span>
            </div>
          </div>
        </div>
        <div class="utility">
          <button class="icon-btn" id="btn-help" type="button" title="操作说明 (?)" aria-label="操作说明">${ICON.help}</button>
          <button class="icon-btn" id="btn-hide" type="button" title="隐藏界面 (H)" aria-label="隐藏界面">${ICON.eyeOff}</button>
        </div>
      </div>

      <div class="toast washi" id="toast" role="status" aria-live="polite"><i class="t-mark"></i><b></b><span></span></div>

      <footer class="deck washi" aria-label="时间、天气与机位控制">
        <div class="deck-group time-group">
          <div class="deck-label">时刻 <span class="en">Time of Day</span></div>
          <div class="time-head">
            <button class="play-btn" id="btn-play" type="button" title="播放 / 暂停时光 (空格)" aria-label="播放或暂停时光"><span id="play-ic">${ICON.pause}</span></button>
            <div class="clock"><span class="clock-num" id="clock-num">18:42</span><span class="clock-phase" id="clock-phase">暮色</span></div>
            <div class="time-presets">${timeChips}</div>
          </div>
          <div class="slider-wrap">
            <input class="time-slider" id="time-slider" type="range" min="0" max="24" step="0.01" value="17.8" aria-label="时间" />
            <div class="time-ticks"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
          </div>
        </div>

        <div class="deck-divider"></div>

        <div class="deck-group weather-group">
          <div class="deck-label">天气 <span class="en">Weather</span></div>
          <div class="pill-row">
            ${weatherPills}
            <button class="tool-btn" id="btn-auto-weather" type="button" title="自动换天 — 让天气自己流转" aria-label="自动换天">
              ${ICON.auto}<span class="tip">自动换天</span>
            </button>
          </div>
        </div>

        <div class="deck-divider"></div>

        <div class="deck-group cam-group">
          <div class="deck-label">机位 <span class="en">Camera</span></div>
          <div class="pill-row">${camPills}</div>
        </div>
      </footer>


      <div class="modal" id="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <div class="modal-card washi">
          <div class="modal-head">
            <div>
              <h2 class="modal-title" id="help-title">港の案内所</h2>
              <div class="modal-sub">A small guide to Shiokaze Harbor</div>
            </div>
            <button class="modal-close" id="btn-help-close" type="button" aria-label="关闭">${ICON.close}</button>
          </div>
          <p class="modal-poem">这是一座会呼吸的小渔港：黄昏时灯塔亮起，雨落进潮声，雪把屋檐轻轻盖住，看板猫在栈桥边等你伸手。拖动画面环视，或拨动时光与天气，慢慢待一会儿。</p>
          <div class="keys">
            <div class="key-row"><span>拖拽 / 环视港口</span><kbd>鼠标左键</kbd></div>
            <div class="key-row"><span>缩放 / 拉近拉远</span><kbd>滚轮</kbd></div>
            <div class="key-row"><span>平移 / 移动视点</span><kbd>右键拖拽</kbd></div>
            <div class="key-row"><span>切换机位</span><kbd>1 – 7</kbd></div>
            <div class="key-row"><span>播放 / 暂停时光</span><kbd>Space</kbd></div>
            <div class="key-row"><span>切换天气 晴 / 云 / 雨 / 雪 / 雾</span><kbd>Q W E R T</kbd></div>
            <div class="key-row"><span>自动换天</span><kbd>A</kbd></div>
            <div class="key-row"><span>在雨天唤一道闪电</span><kbd>F</kbd></div>
            <div class="key-row"><span>隐藏 / 显示界面</span><kbd>H</kbd></div>
            <div class="key-row"><span>摸摸看板猫</span><kbd>轻点小猫</kbd></div>
            <div class="key-row"><span>打开 / 关闭本页</span><kbd>? / Esc</kbd></div>
          </div>
          <div class="modal-foot">
            <span>潮風小港 · 三渲二实验</span>
            <span>模型、纹理与光景皆为程序化生成 · WebGL / Three.js</span>
          </div>
        </div>
      </div>
    `;
  }

  private bind(): void {
    const hideModal = () => this.closeHelp();
    this.root.querySelector('#btn-hide')?.addEventListener('click', () => this.setHidden(true));
    this.root.querySelector('#btn-help')?.addEventListener('click', () => this.openHelp());
    this.root.querySelector('#btn-help-close')?.addEventListener('click', hideModal);
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) hideModal();
    });

    this.el.playBtn.addEventListener('click', () => this.cb.toggleAuto());
    this.el.autoWeatherBtn.addEventListener('click', () => {
      this.cb.toggleAutoWeather();
      this.toastAutoWeather(this.el.autoWeatherBtn.classList.contains('is-active'));
    });

    const slider = this.el.slider;
    slider.addEventListener('pointerdown', () => {
      this.scrubbing = true;
    });
    const endScrub = () => {
      this.scrubbing = false;
    };
    slider.addEventListener('pointerup', endScrub);
    slider.addEventListener('pointercancel', endScrub);
    slider.addEventListener('change', endScrub);
    slider.addEventListener('input', () => {
      const v = parseFloat(slider.value);
      this.scrubbing = true;
      this.cb.setTime(v, { pauseAuto: true });
    });

    this.el.timeChips.forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = parseFloat(btn.dataset.time || '12');
        this.cb.setTime(t, { pauseAuto: true });
      });
    });

    this.el.weatherPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.weather as WeatherKey;
        this.cb.setWeather(k);
      });
    });

    this.el.camPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.cam as CamKey;
        this.cb.setCam(k);
      });
    });

    this.showBtn.addEventListener('click', () => this.setHidden(false));

    window.addEventListener('keydown', (ev) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = ev.key.toLowerCase();
      if (k === 'h') {
        ev.preventDefault();
        this.setHidden(!this.hidden || this.cleanMode);
      } else if (k === '?' || (k === '/' && ev.shiftKey)) {
        ev.preventDefault();
        if (this.modal.classList.contains('is-open')) this.closeHelp();
        else this.openHelp();
      } else if (k === 'escape') {
        if (this.modal.classList.contains('is-open')) this.closeHelp();
      }
    });
  }

  /* ---------------- visibility ---------------- */

  private applyVisibility(): void {
    const visuallyHidden = this.hidden || this.cleanMode;
    this.root.classList.toggle('is-hidden', visuallyHidden);
    this.showBtn.style.display = this.hidden && !this.cleanMode ? 'inline-flex' : 'none';
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!hidden) this.cleanMode = false;
    this.applyVisibility();
  }

  /** URL `ui=0`: hide everything including the restore pill (clean screenshots). */
  setClean(clean: boolean): void {
    this.cleanMode = clean;
    if (clean) this.hidden = true;
    this.applyVisibility();
  }

  toggleHidden(): void {
    this.setHidden(!this.hidden || this.cleanMode);
  }

  openHelp(): void {
    this.modal.classList.add('is-open');
  }

  closeHelp(): void {
    this.modal.classList.remove('is-open');
  }

  isHelpOpen(): boolean {
    return this.modal.classList.contains('is-open');
  }

  /* ---------------- toast ---------------- */

  private showToastRaw(title: string, text: string): void {
    const b = this.toastEl.querySelector('b')!;
    const s = this.toastEl.querySelector('span')!;
    b.textContent = title;
    s.textContent = text;
    this.toastEl.classList.add('is-show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('is-show'), 2800);
  }

  toastAutoWeather(on: boolean): void {
    this.showToastRaw('自动换天', on ? '天气将自行流转' : '天气由你决定');
  }

  toastWeather(key: WeatherKey): void {
    const label = WEATHER_ZH[key] === WEATHER_JP[key] ? WEATHER_ZH[key] : `${WEATHER_ZH[key]} · ${WEATHER_JP[key]}`;
    this.showToastRaw(label, WEATHER_POEM[key]);
  }

  toastTime(presetTitle: string, time: number): void {
    this.showToastRaw(presetTitle, `时光拨到 ${fmtClock(time)}`);
  }

  toastLightning(): void {
    this.showToastRaw('⚡ 雷光', '海面上亮了一瞬，又沉回雨里。');
  }

  setReady(): void {
    this.loader?.classList.add('is-hidden');
  }

  /* ---------------- per-frame sync ---------------- */

  update(state: UiState): void {
    const { env, time } = state;
    const clock = fmtClock(time);
    if (clock !== this.lastClock) {
      this.el.clock.textContent = clock;
      this.lastClock = clock;
    }
    if (env.phaseLabel !== this.lastPhase) {
      this.el.phaseJp.textContent = env.phaseLabel;
      this.el.phaseEn.textContent = env.phaseEn;
      this.el.clockPhase.textContent = PHASE_ZH[env.phaseLabel] ?? env.phaseLabel;
      this.lastPhase = env.phaseLabel;
    }
    const temp = Math.round(env.temperature);
    const meta = `${WEATHER_ZH[state.weather]} · ${temp}°C`;
    if (meta !== this.lastMeta) {
      this.el.metaWeather.textContent = meta;
      this.lastMeta = meta;
    }
    const autoTxt = state.autoTime ? '自动流转中' : '时光已停驻';
    if (autoTxt !== this.lastAuto) {
      this.el.autoState.textContent = autoTxt;
      this.el.liveDot.classList.toggle('is-paused', !state.autoTime);
      this.lastAuto = autoTxt;
    }

    if (!this.scrubbing) {
      const v = String(Math.round(time * 100) / 100);
      if (this.el.slider.value !== v) this.el.slider.value = v;
    }

    // play / pause icon
    const playIc = this.el.playBtn.querySelector('#play-ic') as HTMLElement;
    if (playIc.dataset.state !== String(state.autoTime)) {
      playIc.dataset.state = String(state.autoTime);
      playIc.innerHTML = state.autoTime ? ICON.pause : ICON.play;
      this.el.playBtn.title = state.autoTime ? '暂停时光 (空格)' : '播放时光 (空格)';
    }

    // time chips
    let chip = -1;
    for (let i = 0; i < TIME_CHIPS.length; i++) {
      const c = TIME_CHIPS[i];
      const raw = Math.abs(time - c.time);
      const d = Math.min(raw, 24 - raw);
      if (d < 0.42) chip = i;
    }
    if (chip !== this.lastChip) {
      this.lastChip = chip;
      this.el.timeChips.forEach((b, i) => b.classList.toggle('is-active', i === chip));
    }

    // weather pills + almanac icon
    if (state.weather !== this.lastWeather) {
      this.lastWeather = state.weather;
      this.el.weatherPills.forEach((b) => b.classList.toggle('is-active', b.dataset.weather === state.weather));
      this.el.almanacIcon.innerHTML = WEATHER_ICON[state.weather];
    }

    // camera pills
    const camKey = state.cam ?? '__free__';
    if (camKey !== this.lastCam) {
      this.lastCam = camKey;
      this.el.camPills.forEach((b) => b.classList.toggle('is-active', b.dataset.cam === state.cam));
    }

    // auto weather toggle
    if (state.autoWeather !== this.lastAutoWeather) {
      this.lastAutoWeather = state.autoWeather;
      this.el.autoWeatherBtn.classList.toggle('is-active', state.autoWeather);
    }
  }
}

/** Keyboard map shared with main.ts (weather keys + lightning). */
export function weatherKeyFromEvent(key: string): WeatherKey | null {
  return WEATHER_KEYS[key.toLowerCase()] ?? null;
}

/** Clamp helper re-exported for convenience in main. */
export { clamp };
