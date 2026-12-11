/**
 * 诗音独立桌宠 · 极简纯净桌面 + 高颜值樱粉毛玻璃右键菜单 UI
 * - 桌面常态 100% 只有诗音本人（无任何悬浮按钮条），说话时弹出双语毛玻璃气泡
 * - 右键呼出精致毛玻璃面板：主菜单 / 122条分类搜索语音宝库 / 8表情 / 番茄钟 / 全部系统开关
 */

import type { VoiceEntry } from './voiceEngine';

export interface ExpressionItem {
  id: string;
  label: string;
  color: string;
}

export const PET_EXPRESSIONS: ExpressionItem[] = [
  { id: 'default', label: '默认微笑', color: '#f48fb1' },
  { id: 'happy', label: '开心笑眼', color: '#ff8a65' },
  { id: 'amused', label: '俏皮眨眼', color: '#81c784' },
  { id: 'shy', label: '鼓腮害羞', color: '#f06292' },
  { id: 'surprised', label: '星芒惊喜', color: '#4fc3f7' },
  { id: 'focused', label: '专注凝视', color: '#7986cb' },
  { id: 'sleepy', label: '慵懒困倦', color: '#9575cd' },
  { id: 'smug', label: '得意坏笑', color: '#ba68c8' },
];

export interface PetDailyStats {
  date: string;
  headpats: number;
  chats: number;
  pomodoros: number;
}

export type ScreenWatchPace = 'active' | 'normal' | 'chill';
export type MenuView = 'home' | 'voices' | 'expressions' | 'pomodoro';
type VoiceFilterTab = 'all' | 'orig' | 'daily' | 'app' | 'game' | 'site';

export interface PetUiHandlers {
  onPeekScreen: () => void;
  onRandomChat: () => void;
  onPlayVoice: (id: string) => void;
  onSelectExpression: (id: string) => void;
  onToggleSakura: (enabled: boolean) => void;
  onToggleMute: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleAutoChatter: (enabled: boolean) => void;
  onScreenWatchChange: (enabled: boolean, pace: ScreenWatchPace) => void;
  onToggleFollow: (enabled: boolean) => void;
  onToggleAlwaysOnTop: (enabled: boolean) => void;
  onLockClickThrough: () => void;
  onResetBounds: () => void;
  onRequestQuit: () => void;
  onPomodoroFinish: (mode: 'focus' | 'break') => void;
  onPomodoroStart?: (label: string) => void;
  onUiVisibilityChange?: () => void;
}

export class PetUiController {
  private bubbleEl: HTMLElement;
  private bubbleBadgeEl: HTMLElement;
  private bubbleZhEl: HTMLElement;
  private bubbleJaEl: HTMLElement;
  private waveBars: HTMLElement[];

  private menuEl: HTMLElement;
  private menuBackEl: HTMLButtonElement;
  private menuTitleEl: HTMLElement;
  private menuSubtitleEl: HTMLElement;
  private menuBodyEl: HTMLElement;
  private pomoPillEl: HTMLElement;
  private pomoPillTimeEl: HTMLElement;

  private handlers: PetUiHandlers;
  private voices: VoiceEntry[] = [];
  private activeVoiceId: string | null = null;
  private currentExpression = 'default';
  private sakuraEnabled = false;
  private muted = false;
  private volume = 0.85;
  private autoChatter = true;
  private screenWatch = true;
  private screenWatchPace: ScreenWatchPace = 'normal';
  private followCursor = true;
  private alwaysOnTop = true;

  private menuOpen = false;
  private currentView: MenuView = 'home';
  private voiceTab: VoiceFilterTab = 'all';
  private voiceQuery = '';
  private stats: PetDailyStats;

  // 字幕打字机与自动隐藏定时器
  private bubbleHideTimer: number | null = null;
  private typewriterTimer: number | null = null;

  // 番茄钟状态
  private pomoRunning = false;
  private pomoPaused = false;
  private pomoMode: 'focus' | 'break' = 'focus';
  private pomoRemainingSec = 25 * 60;
  private pomoInterval: number | null = null;

  constructor(handlers: PetUiHandlers) {
    this.handlers = handlers;
    this.stats = {
      date: this.todayKey(),
      headpats: 0,
      chats: 0,
      pomodoros: 0,
    };

    this.bubbleEl = document.getElementById('speech-bubble')!;
    this.bubbleBadgeEl = document.getElementById('bubble-badge')!;
    this.bubbleZhEl = document.getElementById('bubble-zh')!;
    this.bubbleJaEl = document.getElementById('bubble-ja')!;
    this.waveBars = Array.from(document.querySelectorAll('#bubble-wave span')) as HTMLElement[];

    this.menuEl = document.getElementById('pet-menu')!;
    this.menuBackEl = document.getElementById('menu-back') as HTMLButtonElement;
    this.menuTitleEl = document.getElementById('menu-title')!;
    this.menuSubtitleEl = document.getElementById('menu-subtitle')!;
    this.menuBodyEl = document.getElementById('menu-body')!;
    this.pomoPillEl = document.getElementById('pomo-pill')!;
    this.pomoPillTimeEl = document.getElementById('pomo-pill-time')!;

    this.bindEvents();
  }

  private todayKey(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private bindEvents(): void {
    this.menuBackEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.currentView = 'home';
      this.renderMenu();
    });

    const closeBtn = document.getElementById('menu-close');
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeMenu();
    });

    this.pomoPillEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openMenu('pomodoro');
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.menuOpen) {
        this.closeMenu();
      }
    });
  }

  setVoices(voices: VoiceEntry[]): void {
    this.voices = voices;
    if (this.menuOpen) {
      this.renderMenu();
    }
  }

  setState(partial: {
    expressionId?: string;
    sakura?: boolean;
    muted?: boolean;
    volume?: number;
    autoChatter?: boolean;
    screenWatch?: boolean;
    screenWatchPace?: ScreenWatchPace;
    followCursor?: boolean;
    alwaysOnTop?: boolean;
    stats?: PetDailyStats;
  }): void {
    if (partial.expressionId !== undefined) this.currentExpression = partial.expressionId;
    if (partial.sakura !== undefined) this.sakuraEnabled = partial.sakura;
    if (partial.muted !== undefined) this.muted = partial.muted;
    if (partial.volume !== undefined) this.volume = partial.volume;
    if (partial.autoChatter !== undefined) this.autoChatter = partial.autoChatter;
    if (partial.screenWatch !== undefined) this.screenWatch = partial.screenWatch;
    if (partial.screenWatchPace !== undefined) this.screenWatchPace = partial.screenWatchPace;
    if (partial.followCursor !== undefined) this.followCursor = partial.followCursor;
    if (partial.alwaysOnTop !== undefined) this.alwaysOnTop = partial.alwaysOnTop;
    if (partial.stats) {
      if (partial.stats.date === this.todayKey()) {
        this.stats = { ...partial.stats };
      } else {
        this.stats = { date: this.todayKey(), headpats: 0, chats: 0, pomodoros: 0 };
      }
    }
    if (this.menuOpen) {
      this.renderMenu();
    }
  }

  getStats(): PetDailyStats {
    if (this.stats.date !== this.todayKey()) {
      this.stats = { date: this.todayKey(), headpats: 0, chats: 0, pomodoros: 0 };
    }
    return { ...this.stats };
  }

  incrementStat(kind: 'headpats' | 'chats' | 'pomodoros'): PetDailyStats {
    if (this.stats.date !== this.todayKey()) {
      this.stats = { date: this.todayKey(), headpats: 0, chats: 0, pomodoros: 0 };
    }
    this.stats[kind] += 1;
    if (this.menuOpen) {
      this.updateHeaderMeta();
    }
    return { ...this.stats };
  }

  openMenu(view: MenuView = 'home'): void {
    this.currentView = view;
    this.menuOpen = true;
    this.renderMenu();
    this.menuEl.classList.add('is-open');
    document.body.classList.add('menu-open');
    this.handlers.onUiVisibilityChange?.();
  }

  closeMenu(): void {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menuEl.classList.remove('is-open');
    document.body.classList.remove('menu-open');
    this.handlers.onUiVisibilityChange?.();
  }

  isMenuOpen(): boolean {
    return this.menuOpen;
  }

  isPomodoroFocusing(): boolean {
    return this.pomoRunning && !this.pomoPaused && this.pomoMode === 'focus';
  }

  /** 判断某坐标是否落在当前可见交互控件上（防止透明穿透吞掉菜单/药丸点击） */
  isPointOnInteractiveUi(clientX: number, clientY: number): boolean {
    const checkRect = (el: HTMLElement | null, visible: boolean) => {
      if (!el || !visible) return false;
      const r = el.getBoundingClientRect();
      return clientX >= r.left - 4 && clientX <= r.right + 4 && clientY >= r.top - 4 && clientY <= r.bottom + 4;
    };
    if (checkRect(this.menuEl, this.menuOpen)) return true;
    if (checkRect(this.pomoPillEl, (this.pomoRunning || this.pomoPaused) && !this.menuOpen)) return true;
    return false;
  }

  /** 显示诗音说话双语字幕气泡（含打字机逐字浮现） */
  showSpeech(entry: VoiceEntry, contextLabel?: string): void {
    this.activeVoiceId = entry.id;
    if (this.bubbleHideTimer !== null) {
      window.clearTimeout(this.bubbleHideTimer);
      this.bubbleHideTimer = null;
    }
    if (this.typewriterTimer !== null) {
      window.clearInterval(this.typewriterTimer);
      this.typewriterTimer = null;
    }

    const isOriginal = entry.source === 'original_game_voice';
    if (contextLabel) {
      this.bubbleBadgeEl.innerHTML = `<span class="badge-tag">👀 诗音看了一眼</span><span>${this.escapeHtml(contextLabel)}</span>`;
    } else if (isOriginal) {
      this.bubbleBadgeEl.innerHTML = `<span class="badge-tag is-orig">✨ 原声典藏</span><span>${this.escapeHtml(entry.title.replace(/^原声(彩蛋|典藏)\s*·\s*/, ''))}</span>`;
    } else {
      this.bubbleBadgeEl.innerHTML = `<span class="badge-tag">🌸 诗音</span><span>${this.escapeHtml(entry.title)}</span>`;
    }

    this.bubbleJaEl.textContent = entry.ja;
    this.bubbleJaEl.style.display = entry.ja ? 'block' : 'none';
    this.bubbleEl.classList.add('is-visible', 'is-speaking');

    const fullZh = entry.zh;
    let charIdx = 0;
    this.bubbleZhEl.textContent = '';
    const stepMs = Math.max(18, Math.min(36, Math.round(1350 / Math.max(8, fullZh.length))));
    this.typewriterTimer = window.setInterval(() => {
      charIdx += 1;
      this.bubbleZhEl.textContent = fullZh.slice(0, charIdx);
      if (charIdx >= fullZh.length && this.typewriterTimer !== null) {
        window.clearInterval(this.typewriterTimer);
        this.typewriterTimer = null;
      }
    }, stepMs);

    if (this.menuOpen && this.currentView === 'voices') {
      this.refreshVoicePlayingHighlight();
    }
  }

  finishSpeech(keepMs = 2400): void {
    this.activeVoiceId = null;
    this.bubbleEl.classList.remove('is-speaking');
    this.updateAudioLevel(0);

    if (this.bubbleHideTimer !== null) {
      window.clearTimeout(this.bubbleHideTimer);
    }
    this.bubbleHideTimer = window.setTimeout(() => {
      this.bubbleHideTimer = null;
      this.bubbleEl.classList.remove('is-visible');
    }, keepMs);

    if (this.menuOpen && this.currentView === 'voices') {
      this.refreshVoicePlayingHighlight();
    }
  }

  showNotice(badge: string, zh: string, ja = '', durationMs = 2400): void {
    if (this.activeVoiceId) return;
    if (this.bubbleHideTimer !== null) {
      window.clearTimeout(this.bubbleHideTimer);
      this.bubbleHideTimer = null;
    }
    if (this.typewriterTimer !== null) {
      window.clearInterval(this.typewriterTimer);
      this.typewriterTimer = null;
    }
    this.bubbleBadgeEl.innerHTML = `<span class="badge-tag">${this.escapeHtml(badge)}</span>`;
    this.bubbleZhEl.textContent = zh;
    this.bubbleJaEl.textContent = ja;
    this.bubbleJaEl.style.display = ja ? 'block' : 'none';
    this.bubbleEl.classList.add('is-visible');
    this.bubbleEl.classList.remove('is-speaking');

    this.bubbleHideTimer = window.setTimeout(() => {
      this.bubbleHideTimer = null;
      this.bubbleEl.classList.remove('is-visible');
    }, durationMs);
  }

  updateAudioLevel(energy: number): void {
    if (this.waveBars.length === 0) return;
    const t = performance.now() * 0.015;
    for (let i = 0; i < this.waveBars.length; i++) {
      const mod = 0.55 + 0.45 * Math.sin(t + i * 1.9);
      const h = energy > 0.03 ? Math.round(4 + Math.min(1, energy * 1.25) * 11 * mod) : 3;
      this.waveBars[i].style.height = `${h}px`;
    }
  }

  // ===== 番茄钟 =====
  startPomodoro(seconds: number, mode: 'focus' | 'break', label?: string): void {
    this.stopPomodoro(false);
    this.pomoMode = mode;
    this.pomoRemainingSec = seconds;
    this.pomoRunning = true;
    this.pomoPaused = false;
    this.updatePomoPill();
    if (this.menuOpen && this.currentView === 'pomodoro') this.renderMenu();

    const showLabel = label || (mode === 'focus' ? `${Math.round(seconds / 60)} 分钟专注` : '5 分钟休息');
    this.handlers.onPomodoroStart?.(showLabel);

    this.pomoInterval = window.setInterval(() => {
      if (!this.pomoRunning || this.pomoPaused) return;
      this.pomoRemainingSec -= 1;
      if (this.pomoRemainingSec <= 0) {
        const finishedMode = this.pomoMode;
        this.stopPomodoro(false);
        this.handlers.onPomodoroFinish(finishedMode);
      } else {
        this.updatePomoPill();
        const timerNode = document.getElementById('pomo-drawer-clock');
        if (timerNode) timerNode.textContent = this.formatClock(this.pomoRemainingSec);
      }
    }, 1000);
  }

  togglePausePomodoro(): void {
    if (!this.pomoRunning) return;
    this.pomoPaused = !this.pomoPaused;
    this.updatePomoPill();
    if (this.menuOpen && this.currentView === 'pomodoro') this.renderMenu();
  }

  stopPomodoro(notify = false): void {
    if (this.pomoInterval !== null) {
      window.clearInterval(this.pomoInterval);
      this.pomoInterval = null;
    }
    this.pomoRunning = false;
    this.pomoPaused = false;
    this.updatePomoPill();
    if (this.menuOpen && this.currentView === 'pomodoro') this.renderMenu();
    if (notify) {
      this.showNotice('🍅 番茄钟', '已结束本次计时，随时可以再叫我陪你哦。', '', 2000);
    }
  }

  private updatePomoPill(): void {
    const show = this.pomoRunning || this.pomoPaused;
    this.pomoPillEl.classList.toggle('is-visible', show);
    if (show) {
      const icon = this.pomoPaused ? '⏸' : this.pomoMode === 'focus' ? '🍅' : '☕';
      this.pomoPillTimeEl.textContent = `${icon} ${this.formatClock(this.pomoRemainingSec)}`;
    }
  }

  private formatClock(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  // ===== 右键毛玻璃菜单渲染 =====
  private updateHeaderMeta(): void {
    const st = this.getStats();
    this.menuBackEl.style.display = this.currentView === 'home' ? 'none' : 'inline-flex';
    if (this.currentView === 'home') {
      this.menuTitleEl.textContent = '🌸 诗音 Shion · 菜单';
      this.menuSubtitleEl.textContent = `今日陪伴 · 摸头 ${st.headpats} · 对话 ${st.chats} · 专注 ${st.pomodoros}`;
    } else if (this.currentView === 'voices') {
      this.menuTitleEl.textContent = `🎵 诗音语音宝库（${this.voices.length}条）`;
      this.menuSubtitleEl.textContent = 'Shion-v2Pro 原作性格定制 + 《eden*》原版原声';
    } else if (this.currentView === 'expressions') {
      this.menuTitleEl.textContent = '😊 切换诗音常驻表情';
      this.menuSubtitleEl.textContent = '摸头 / 戳脸 / 看屏也会自动触发表情哦';
    } else {
      this.menuTitleEl.textContent = '🍅 诗音陪伴番茄钟';
      this.menuSubtitleEl.textContent = '专注期间自动安静陪伴，结束时语音夸夸';
    }
  }

  private classifyVoiceTab(v: VoiceEntry): VoiceFilterTab {
    if (v.source === 'original_game_voice') return 'orig';
    if (v.id.startsWith('app_')) return 'app';
    if (v.id.startsWith('game_')) return 'game';
    if (v.id.startsWith('site_')) return 'site';
    return 'daily';
  }

  private renderVoiceListHtml(): string {
    const q = this.voiceQuery.trim().toLowerCase();
    const filtered = this.voices.filter((v) => {
      if (this.voiceTab !== 'all' && this.classifyVoiceTab(v) !== this.voiceTab) return false;
      if (q) {
        const hay = `${v.title} ${v.zh} ${v.ja} ${v.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      return `<div class="empty-hint">没有找到匹配的诗音语音呢～</div>`;
    }

    return filtered
      .map((item) => {
        const playing = this.activeVoiceId === item.id;
        const isOrig = item.source === 'original_game_voice';
        return `
          <button class="voice-item ${playing ? 'is-playing' : ''}" data-voice-id="${this.escapeHtml(item.id)}">
            <div class="voice-item-top">
              <span class="voice-title">${playing ? '♪ ' : ''}${this.escapeHtml(item.title)}</span>
              ${isOrig ? '<span class="voice-pill-orig">原声</span>' : ''}
            </div>
            <div class="voice-sub">${this.escapeHtml(item.zh)}</div>
          </button>
        `;
      })
      .join('');
  }

  private bindVoiceListClicks(): void {
    this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.voice-item').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const vid = btn.dataset.voiceId;
        if (vid) this.handlers.onPlayVoice(vid);
      });
    });
  }

  private refreshVoicePlayingHighlight(): void {
    this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.voice-item').forEach((btn) => {
      btn.classList.toggle('is-playing', btn.dataset.voiceId === this.activeVoiceId);
    });
  }

  private renderMenu(): void {
    this.updateHeaderMeta();

    if (this.currentView === 'home') {
      const volPct = Math.round(this.volume * 100);
      const muteIcon = this.muted ? '🔇' : this.volume < 0.45 ? '🔉' : '🔊';
      const pomoSub = this.pomoRunning
        ? `${this.pomoPaused ? '已暂停' : '进行中'} ${this.formatClock(this.pomoRemainingSec)}`
        : '25m 专注 / 语音夸夸';

      this.menuBodyEl.innerHTML = `
        <div class="quick-grid">
          <button id="act-peek" class="quick-card is-hero">
            <span class="quick-icon">👀</span>
            <span class="quick-text">
              <span class="quick-title">看看我在干嘛</span>
              <span class="quick-sub">识别当前游戏/软件</span>
            </span>
          </button>
          <button id="act-chat" class="quick-card">
            <span class="quick-icon">💬</span>
            <span class="quick-text">
              <span class="quick-title">随口聊一句</span>
              <span class="quick-sub">随机原味日语台词</span>
            </span>
          </button>
          <button id="act-voices" class="quick-card">
            <span class="quick-icon">🎵</span>
            <span class="quick-text">
              <span class="quick-title">诗音语音宝库</span>
              <span class="quick-sub">共 ${this.voices.length} 条 · 分类点播</span>
            </span>
          </button>
          <button id="act-expr" class="quick-card">
            <span class="quick-icon">😊</span>
            <span class="quick-text">
              <span class="quick-title">切换表情</span>
              <span class="quick-sub">8 种 Live2D 表情</span>
            </span>
          </button>
        </div>

        <div class="menu-section">
          <div class="vol-row">
            <button id="act-mute" class="vol-mute-btn" title="静音切换">${muteIcon}</button>
            <input id="menu-vol" type="range" min="0" max="100" value="${volPct}" />
            <span id="menu-vol-pct" class="vol-pct">${this.muted ? '静音' : `${volPct}%`}</span>
          </div>
          <div class="setting-row" style="margin-top:8px;padding-top:8px;border-top:1px dashed rgba(244,158,190,.28)">
            <span>👀 时不时看屏陪伴</span>
            <button id="act-watch" class="mini-toggle ${this.screenWatch ? 'is-on' : ''}">${this.screenWatch ? '已开启' : '已关闭'}</button>
          </div>
          ${
            this.screenWatch
              ? `<div class="setting-row">
                   <span>⏱ 看屏频率</span>
                   <div class="pace-group">
                     <button class="pace-btn ${this.screenWatchPace === 'active' ? 'is-on' : ''}" data-pace="active">活跃</button>
                     <button class="pace-btn ${this.screenWatchPace === 'normal' ? 'is-on' : ''}" data-pace="normal">适中</button>
                     <button class="pace-btn ${this.screenWatchPace === 'chill' ? 'is-on' : ''}" data-pace="chill">偶尔</button>
                   </div>
                 </div>`
              : ''
          }
          <div class="setting-row">
            <span>🍅 诗音陪伴番茄钟</span>
            <button id="act-pomo" class="mini-toggle ${this.pomoRunning ? 'is-on' : ''}">${pomoSub}</button>
          </div>
        </div>

        <div class="chip-grid">
          <button id="act-sakura" class="chip-toggle ${this.sakuraEnabled ? 'is-on' : ''}">
            <span>🌸 樱花微飘</span><span class="chip-dot"></span>
          </button>
          <button id="act-auto" class="chip-toggle ${this.autoChatter ? 'is-on' : ''}">
            <span>🫧 空闲闲聊</span><span class="chip-dot"></span>
          </button>
          <button id="act-follow" class="chip-toggle ${this.followCursor ? 'is-on' : ''}">
            <span>🧭 鼠标跟随</span><span class="chip-dot"></span>
          </button>
          <button id="act-top" class="chip-toggle ${this.alwaysOnTop ? 'is-on' : ''}">
            <span>📌 始终置顶</span><span class="chip-dot"></span>
          </button>
        </div>

        <div class="menu-footer-actions">
          <button id="act-lock" class="foot-btn" title="防误触穿透，可在系统托盘解除">🔒 穿透锁定</button>
          <button id="act-reset" class="foot-btn">↺ 重置位置</button>
          <button id="act-quit" class="foot-btn is-quit">退出诗音</button>
        </div>
      `;

      document.getElementById('act-peek')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeMenu();
        this.handlers.onPeekScreen();
      });
      document.getElementById('act-chat')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeMenu();
        this.handlers.onRandomChat();
      });
      document.getElementById('act-voices')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.currentView = 'voices';
        this.renderMenu();
      });
      document.getElementById('act-expr')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.currentView = 'expressions';
        this.renderMenu();
      });
      document.getElementById('act-pomo')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.currentView = 'pomodoro';
        this.renderMenu();
      });
      document.getElementById('act-mute')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handlers.onToggleMute();
      });

      const volInput = document.getElementById('menu-vol') as HTMLInputElement | null;
      volInput?.addEventListener('input', () => {
        const nextVol = Number(volInput.value) / 100;
        this.volume = nextVol;
        const pct = document.getElementById('menu-vol-pct');
        if (pct) pct.textContent = `${Math.round(nextVol * 100)}%`;
        this.handlers.onVolumeChange(nextVol);
      });

      document.getElementById('act-watch')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.screenWatch = !this.screenWatch;
        this.handlers.onScreenWatchChange(this.screenWatch, this.screenWatchPace);
        this.renderMenu();
      });

      this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.pace-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pace = (btn.dataset.pace as ScreenWatchPace) || 'normal';
          this.screenWatch = true;
          this.screenWatchPace = pace;
          this.handlers.onScreenWatchChange(true, pace);
          this.renderMenu();
        });
      });

      document.getElementById('act-sakura')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.sakuraEnabled = !this.sakuraEnabled;
        this.handlers.onToggleSakura(this.sakuraEnabled);
        this.renderMenu();
      });
      document.getElementById('act-auto')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.autoChatter = !this.autoChatter;
        this.handlers.onToggleAutoChatter(this.autoChatter);
        this.renderMenu();
      });
      document.getElementById('act-follow')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.followCursor = !this.followCursor;
        this.handlers.onToggleFollow(this.followCursor);
        this.renderMenu();
      });
      document.getElementById('act-top')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.alwaysOnTop = !this.alwaysOnTop;
        this.handlers.onToggleAlwaysOnTop(this.alwaysOnTop);
        this.renderMenu();
      });
      document.getElementById('act-lock')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeMenu();
        this.handlers.onLockClickThrough();
      });
      document.getElementById('act-reset')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handlers.onResetBounds();
      });
      document.getElementById('act-quit')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeMenu();
        this.handlers.onRequestQuit();
      });
    } else if (this.currentView === 'voices') {
      const counts = { all: this.voices.length, orig: 0, daily: 0, app: 0, game: 0, site: 0 };
      for (const v of this.voices) counts[this.classifyVoiceTab(v)]++;

      const tabs: Array<[VoiceFilterTab, string]> = [
        ['all', `全部 ${counts.all}`],
        ['orig', `✨ 原声 ${counts.orig}`],
        ['daily', `🌸 日常 ${counts.daily}`],
        ['app', `💻 软件 ${counts.app}`],
        ['game', `🎮 游戏 ${counts.game}`],
        ['site', `🌐 网站 ${counts.site}`],
      ];

      this.menuBodyEl.innerHTML = `
        <div class="voice-search-wrap">
          <input id="voice-search" type="text" placeholder="搜索语音（如：原神 / 钢4 / 网安 / 摸头）..." value="${this.escapeHtml(this.voiceQuery)}" />
        </div>
        <div class="cat-tabs">
          ${tabs
            .map(
              ([id, label]) =>
                `<button class="cat-tab ${this.voiceTab === id ? 'is-active' : ''}" data-tab="${id}">${label}</button>`
            )
            .join('')}
        </div>
        <div id="voice-list-box">${this.renderVoiceListHtml()}</div>
      `;

      const searchInput = document.getElementById('voice-search') as HTMLInputElement | null;
      searchInput?.addEventListener('input', () => {
        this.voiceQuery = searchInput.value;
        const box = document.getElementById('voice-list-box');
        if (box) {
          box.innerHTML = this.renderVoiceListHtml();
          this.bindVoiceListClicks();
        }
      });

      this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.cat-tab').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.voiceTab = (btn.dataset.tab as VoiceFilterTab) || 'all';
          this.renderMenu();
        });
      });

      this.bindVoiceListClicks();
    } else if (this.currentView === 'expressions') {
      this.menuBodyEl.innerHTML = `
        <div class="expr-grid">
          ${PET_EXPRESSIONS.map(
            (expr) => `
              <button class="expr-btn ${this.currentExpression === expr.id ? 'is-active' : ''}" data-expr-id="${expr.id}">
                <span class="expr-dot" style="background:${expr.color}"></span>
                <span>${expr.label}</span>
              </button>`
          ).join('')}
        </div>
        <div class="drawer-tip">💡 平时直接摸头、戳脸、点身体也会触发不同表情与语音哦！</div>
      `;

      this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.expr-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const eid = btn.dataset.exprId;
          if (eid) {
            this.currentExpression = eid;
            this.handlers.onSelectExpression(eid);
            this.renderMenu();
          }
        });
      });
    } else if (this.currentView === 'pomodoro') {
      const clockText = this.formatClock(this.pomoRemainingSec);
      const statusText = this.pomoRunning
        ? this.pomoPaused
          ? '已暂停 · 随时继续'
          : this.pomoMode === 'focus'
            ? '诗音正在安静陪你专注…'
            : '轻松小憩时间～'
        : '选一档专注时长，完成后诗音会夸夸你哦';

      this.menuBodyEl.innerHTML = `
        <div class="pomo-clock-box">
          <div id="pomo-drawer-clock" class="pomo-clock">${clockText}</div>
          <div class="pomo-status">${statusText}</div>
        </div>
        <div class="pomo-presets">
          <button class="pomo-preset-btn" data-sec="1500" data-mode="focus" data-label="25 分钟专注">🍅 25m 专注</button>
          <button class="pomo-preset-btn" data-sec="900" data-mode="focus" data-label="15 分钟短专注">⏱ 15m 短专注</button>
          <button class="pomo-preset-btn" data-sec="300" data-mode="break" data-label="5 分钟休息">☕ 5m 休息</button>
          <button class="pomo-preset-btn is-demo" data-sec="10" data-mode="focus" data-label="10 秒夸夸体验">✨ 10s 体验</button>
        </div>
        ${
          this.pomoRunning
            ? `<div class="pomo-actions">
                 <button id="pomo-pause-btn" class="pomo-act-btn">${this.pomoPaused ? '▶ 继续计时' : '⏸ 暂停'}</button>
                 <button id="pomo-stop-btn" class="pomo-act-btn is-danger">⏹ 结束</button>
               </div>`
            : ''
        }
      `;

      this.menuBodyEl.querySelectorAll<HTMLButtonElement>('.pomo-preset-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const sec = Number(btn.dataset.sec || '1500');
          const mode = btn.dataset.mode === 'break' ? 'break' : 'focus';
          const label = btn.dataset.label || '';
          this.startPomodoro(sec, mode, label);
          this.closeMenu();
        });
      });

      document.getElementById('pomo-pause-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePausePomodoro();
      });
      document.getElementById('pomo-stop-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.stopPomodoro(true);
      });
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
