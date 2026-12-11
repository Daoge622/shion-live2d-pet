import { Live2DWebGLRenderer } from '../../langcore-live2d-studio/src/engine/webglRenderer';
import { Live2DPhysicsEngine } from '../../langcore-live2d-studio/src/engine/physics';
import { parseRigManifest } from '../../langcore-live2d-studio/src/characters/parseRig';
import {
  createDefaultParams,
  EXPRESSION_PRESETS,
  type ParamId,
  type ParamValues,
  type PhysicsConfig,
  type RenderOptions,
} from '../../langcore-live2d-studio/src/types/live2d';
import { PetParticleSystem, type ParticleKind } from './particles';
import { ShionVoiceEngine, type VoiceEntry } from './voiceEngine';
import { PetUiController, type MenuView, type PetDailyStats, type ScreenWatchPace } from './petUi';

export interface PetSettings {
  followCursor: boolean;
  alwaysOnTop: boolean;
  expressionId: string;
  volume: number;
  muted: boolean;
  autoChatter: boolean;
  screenWatch: boolean;
  screenWatchPace: ScreenWatchPace;
  ambientSakura: boolean;
  stats?: PetDailyStats;
}

export interface ScreenPeekInfo {
  category: string;
  fallbackCategory?: string;
  label: string;
  staySec: number;
  isLateNight: boolean;
}

declare global {
  interface Window {
    wallpaperPropertyListener?: {
      applyUserProperties?: (props: Record<string, { value: unknown }>) => void;
    };
    asteriskPet?: {
      setIgnoreMouse: (ignore: boolean) => void;
      openContextMenu: () => void;
      startDrag: () => void;
      scaleBy: (deltaY: number) => void;
      getSettings: () => Promise<Partial<PetSettings>>;
      saveSettings: (patch: Partial<PetSettings>) => void;
      peekScreen: () => Promise<ScreenPeekInfo>;
      setAlwaysOnTop: (enabled: boolean) => void;
      setClickThrough: (locked: boolean) => void;
      resetBounds: () => void;
      requestQuit: () => void;
      notifyReadyToQuit: () => void;
      onCommand: (cb: (cmd: { type: string; value?: unknown }) => void) => void;
      onGlobalCursor: (cb: (pos: { nx: number; ny: number }) => void) => void;
    };
    __asteriskPetDebug?: {
      playVoice: (id: string) => Promise<void>;
      openMenu: (view: MenuView | null) => void;
      burst: (kind: ParticleKind) => void;
      setExpression: (id: string) => void;
      setAmbientSakura: (enabled: boolean) => void;
      startPomodoro: (sec: number) => void;
      forceSpeechFrame: (id: string, openY?: number, ctx?: string) => Promise<void>;
      setLip: (openY: number | null, energy?: number) => void;
      setGaze: (nx: number, ny: number) => void;
      setTouch: (ix: number, iy: number, iz: number, blush?: number, squint?: number) => void;
      hideSpeech: () => void;
      celebrate: () => void;
    };
  }
}

const MODE = new URLSearchParams(window.location.search).get('mode') === 'pet' ? 'pet' : 'wallpaper';

interface AppConfig {
  followCursor: boolean;
  sensitivity: number;
  parallax: number;
  windStrength: number;
  charScale: number;
  charOffsetY: number;
  expressionId: string;
  showFlowers: boolean;
  showButterflies: boolean;
  autoBlink: boolean;
}

const config: AppConfig = {
  followCursor: true,
  sensitivity: 1.0,
  parallax: 1.0,
  windStrength: 0.7,
  // 去掉底部悬浮控制栏后画面更纯净修长，同时上方依然保留充足双语气泡留白
  charScale: MODE === 'pet' ? 0.84 : 1.02,
  charOffsetY: MODE === 'pet' ? -0.075 : -0.04,
  expressionId: 'default',
  showFlowers: true,
  showButterflies: true,
  autoBlink: true,
};

const physicsConfig: PhysicsConfig = {
  enabled: true,
  hairStiffness: 1.0,
  hairDamping: 0.72,
  eyeJellyIntensity: 1.15,
  clothIntensity: 1.2,
  earBounce: 1.05,
  bustIntensity: 1.0,
  bustSoftness: 1.0,
  breathEnabled: true,
  breathSpeed: 1.0,
  breathAmp: 1.0,
  autoBlink: true,
  blinkInterval: 3.4,
  ledPulse: false,
};

const QUICK_EXPRESSIONS = ['happy', 'amused', 'shy', 'surprised'];
let transientExprId: string | null = null;
let transientExprTimer = 0;

let touchImpulseX = 0;
let touchImpulseY = 0;
let touchImpulseZ = 0;
let touchBlushBoost = 0;
let headpatSquint = 0;

let targetNX = 0;
let targetNY = 0;
let smoothNX = 0;
let smoothNY = 0;
let debugMouthOverride: number | null = null;

const currentParams: ParamValues = createDefaultParams();
const targetParams: ParamValues = createDefaultParams();

function normalizeExpressionId(id: string): string {
  if (id === 'neutral') return 'default';
  if (id === 'wink') return 'amused';
  return id;
}

// 贴合《eden*》诗音原作安静温柔人设的表情口型柔化覆写
const SHION_EXPRESSION_SOFTEN: Record<string, Partial<ParamValues>> = {
  default: {
    ParamMouthOpenY: 0,
    ParamMouthForm: 0.26,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
  },
  happy: {
    ParamMouthOpenY: 0.06,
    ParamMouthForm: 0.54,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamEyeLSmile: 0.82,
    ParamEyeRSmile: 0.82,
  },
  amused: {
    ParamMouthOpenY: 0.1,
    ParamMouthForm: 0.48,
    ParamMouthX: 0.16,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
  },
  shy: {
    ParamMouthOpenY: 0.04,
    ParamMouthForm: -0.15,
    ParamMouthFunnel: 0.12,
    ParamMouthPucker: 0.36,
    ParamMouthX: -0.08,
    ParamCheekPuff: 0.38,
  },
  surprised: {
    ParamMouthOpenY: 0.28,
    ParamMouthForm: 0.05,
    ParamMouthFunnel: 0.36,
    ParamMouthPucker: 0.18,
  },
  sleepy: {
    ParamMouthOpenY: 0.08,
    ParamMouthForm: 0.05,
    ParamMouthFunnel: 0.18,
    ParamMouthPucker: 0.12,
  },
  smug: {
    ParamMouthOpenY: 0,
    ParamMouthForm: 0.52,
    ParamMouthX: 0.25,
  },
};

function applyExpressionToTarget(exprId: string) {
  const normalized = normalizeExpressionId(exprId);
  const defaults = createDefaultParams();
  const preset = EXPRESSION_PRESETS.find((e) => e.id === normalized);
  for (const k of Object.keys(defaults) as ParamId[]) {
    targetParams[k] = defaults[k];
  }
  if (preset) {
    for (const [k, v] of Object.entries(preset.params)) {
      if (typeof v === 'number') {
        targetParams[k as ParamId] = v;
      }
    }
  }
  const soften = SHION_EXPRESSION_SOFTEN[normalized];
  if (soften) {
    for (const [k, v] of Object.entries(soften)) {
      if (typeof v === 'number') {
        targetParams[k as ParamId] = v;
      }
    }
  }
}

function clientToModelCoords(
  clientX: number,
  clientY: number,
  canvasW: number,
  canvasH: number,
  zoom: number,
  panY: number
): { mx: number; my: number } {
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const modelAspect = canvasW / canvasH;
  const viewAspect = vw / vh;
  const scaleX = viewAspect > modelAspect ? modelAspect / viewAspect : 1.0;
  const scaleY = viewAspect > modelAspect ? 1.0 : viewAspect / modelAspect;

  const ndcX = (clientX / vw) * 2 - 1;
  const ndcY = 1 - (clientY / vh) * 2;
  const normX = ndcX / (zoom * scaleX);
  const normY = -((ndcY - panY) / (zoom * scaleY));

  return {
    mx: ((normX + 1) * 0.5) * canvasW,
    my: ((normY + 1) * 0.5) * canvasH,
  };
}

type HitZone = 'head' | 'cheek_l' | 'cheek_r' | 'body';

function detectHitZone(mx: number, my: number): HitZone {
  if (my <= 192 && mx >= 250 && mx <= 614) return 'head';
  if (my > 192 && my <= 290 && mx >= 330 && mx <= 534) return mx < 432 ? 'cheek_r' : 'cheek_l';
  return 'body';
}

async function boot() {
  const canvas = document.getElementById('live2d-canvas') as HTMLCanvasElement;
  const bgLayer = document.getElementById('bg-layer') as HTMLElement | null;
  const fgFlowers = document.getElementById('fg-flowers') as HTMLElement | null;
  const fgButterflies = document.getElementById('fg-butterflies') as HTMLElement | null;
  const fxCanvas = document.getElementById('fx-canvas') as HTMLCanvasElement | null;

  const renderer = new Live2DWebGLRenderer(canvas);
  const physics = new Live2DPhysicsEngine();

  const rigRes = await fetch('./characters/asterisk/rig.json');
  const rigRaw = await rigRes.json();
  const manifest = parseRigManifest(rigRaw);
  await renderer.loadRig(manifest, {
    bangsShadow: { alpha: 0.14, offsetY: 8 },
  });

  applyExpressionToTarget(config.expressionId);

  let particles: PetParticleSystem | null = null;
  let voiceEngine: ShionVoiceEngine | null = null;
  let petUi: PetUiController | null = null;
  let quittingWithGoodbye = false;
  let lastPointerX = -999;
  let lastPointerY = -999;

  // 时不时看屏陪伴与防复读状态
  let screenWatchEnabled = true;
  let screenWatchPace: ScreenWatchPace = 'normal';
  let pendingSpeechContext: string | undefined;
  let lastSpeakAt = Date.now();
  let lastAutoScreenCategory = '';
  let lastPeekedCategory = '';
  let repeatCategoryToggle = false;
  let nextScreenPeekDelayMs = 175_000;

  const rollNextScreenPeekDelay = (pace: ScreenWatchPace): number => {
    if (pace === 'active') return (68 + Math.random() * 52) * 1000;
    if (pace === 'chill') return (300 + Math.random() * 170) * 1000;
    return (150 + Math.random() * 95) * 1000;
  };

  const savePatch = (patch: Partial<PetSettings>) => {
    window.asteriskPet?.saveSettings(patch);
  };

  let lastSentIgnore: boolean | null = null;
  const sendIgnoreMouseDedup = (ignore: boolean) => {
    if (!window.asteriskPet || lastSentIgnore === ignore) return;
    lastSentIgnore = ignore;
    window.asteriskPet.setIgnoreMouse(ignore);
  };

  const refreshMouseIgnore = (clientX = lastPointerX, clientY = lastPointerY) => {
    if (MODE !== 'pet' || !window.asteriskPet) return;
    if (clientX < 0 || clientY < 0) return;
    const onUi = petUi ? petUi.isPointOnInteractiveUi(clientX, clientY) : false;
    const onChar = renderer.isOpaqueAtClientPoint(clientX, clientY, 16);
    sendIgnoreMouseDedup(!(onUi || onChar));
  };

  const peekAndComment = async (manual: boolean) => {
    if (!voiceEngine || !window.asteriskPet?.peekScreen) return;
    if (!manual && (voiceEngine.isSpeaking() || quittingWithGoodbye || petUi?.isPomodoroFocusing())) {
      return;
    }
    try {
      const info = await window.asteriskPet.peekScreen();
      let targetCat = info.category || 'screen_browser';
      const fallbackCat = info.fallbackCategory || 'screen_browser';
      let contextLabel = info.label || '正在专注电脑';

      // 深夜自动看屏时 35% 概率关心别熬夜
      if (!manual && info.isLateNight && targetCat !== 'screen_shion' && Math.random() < 0.35) {
        targetCat = 'screen_latenight';
        contextLabel = '深夜陪伴提醒';
      } else if (targetCat === lastPeekedCategory && fallbackCat !== targetCat) {
        // 如果连续两次停在同一个软件/游戏，智能在“专属台词”与“通用场景台词”间交替，绝不单调复读
        repeatCategoryToggle = !repeatCategoryToggle;
        if (repeatCategoryToggle) {
          targetCat = fallbackCat;
        }
      } else {
        repeatCategoryToggle = false;
      }

      // 可爱微歪头偷看小动作
      touchImpulseZ = (Math.random() > 0.5 ? 1 : -1) * 5.0;
      touchImpulseY = -2.6;
      if (targetCat === 'screen_shion' || targetCat === 'site_secret_tease') {
        touchBlushBoost = 0.7;
      }

      pendingSpeechContext = contextLabel;
      lastAutoScreenCategory = info.category;
      lastPeekedCategory = info.category;

      let played = await voiceEngine.playCategory(targetCat);
      if (!played && fallbackCat !== targetCat) {
        played = await voiceEngine.playCategory(fallbackCat);
      }
      if (!played) {
        pendingSpeechContext = undefined;
        await voiceEngine.playRandomChat();
      } else if (manual) {
        const stats = petUi?.incrementStat('chats');
        if (stats) savePatch({ stats });
      }
      nextScreenPeekDelayMs = rollNextScreenPeekDelay(screenWatchPace);
    } catch {
      pendingSpeechContext = undefined;
    }
  };

  if (MODE === 'pet') {
    if (fxCanvas) {
      particles = new PetParticleSystem(fxCanvas);
    }

    voiceEngine = new ShionVoiceEngine({
      onSpeakStart: (entry: VoiceEntry) => {
        lastSpeakAt = Date.now();
        const expr = normalizeExpressionId(entry.expression || 'default');
        transientExprId = expr;
        transientExprTimer = 14;
        applyExpressionToTarget(expr);
        const ctxLabel = pendingSpeechContext;
        pendingSpeechContext = undefined;
        petUi?.showSpeech(entry, ctxLabel);

        const cx = window.innerWidth * 0.5;
        const headTopY = window.innerHeight * 0.21;
        particles?.burst(entry.particle || 'petal', cx - 64, headTopY + 22, 4);
        particles?.burst(entry.particle || 'petal', cx + 64, headTopY + 22, 4);
        if (entry.source === 'original_game_voice') {
          particles?.burst('sparkle', cx, headTopY, 5);
        }
      },
      onSpeakEnd: () => {
        lastSpeakAt = Date.now();
        transientExprTimer = 1.6;
        petUi?.finishSpeech(2400);
        if (quittingWithGoodbye) {
          window.setTimeout(() => window.asteriskPet?.notifyReadyToQuit(), 650);
        }
      },
    });

    petUi = new PetUiController({
      onPeekScreen: () => {
        void peekAndComment(true);
      },
      onRandomChat: () => {
        if (!voiceEngine) return;
        const stats = petUi?.incrementStat('chats');
        if (stats) savePatch({ stats });
        void voiceEngine.playRandomChat();
      },
      onPlayVoice: (id) => {
        if (!voiceEngine) return;
        const stats = petUi?.incrementStat('chats');
        if (stats) savePatch({ stats });
        void voiceEngine.playById(id);
      },
      onSelectExpression: (id) => {
        config.expressionId = normalizeExpressionId(id);
        transientExprId = null;
        applyExpressionToTarget(config.expressionId);
        savePatch({ expressionId: config.expressionId });
      },
      onToggleSakura: (enabled) => {
        particles?.setAmbientSakura(enabled);
        savePatch({ ambientSakura: enabled });
      },
      onToggleMute: () => {
        if (!voiceEngine) return;
        const nextMuted = !voiceEngine.isMuted();
        voiceEngine.setMuted(nextMuted);
        petUi?.setState({ muted: nextMuted });
        savePatch({ muted: nextMuted });
      },
      onVolumeChange: (vol) => {
        if (!voiceEngine) return;
        voiceEngine.setVolume(vol);
        if (vol > 0 && voiceEngine.isMuted()) {
          voiceEngine.setMuted(false);
          petUi?.setState({ muted: false, volume: vol });
          savePatch({ muted: false, volume: vol });
        } else {
          savePatch({ volume: vol });
        }
      },
      onToggleAutoChatter: (enabled) => {
        voiceEngine?.setAutoChatter(enabled);
        savePatch({ autoChatter: enabled });
      },
      onScreenWatchChange: (enabled, pace) => {
        screenWatchEnabled = enabled;
        screenWatchPace = pace;
        nextScreenPeekDelayMs = rollNextScreenPeekDelay(pace);
        savePatch({ screenWatch: enabled, screenWatchPace: pace });
      },
      onToggleFollow: (enabled) => {
        config.followCursor = enabled;
        savePatch({ followCursor: enabled });
      },
      onToggleAlwaysOnTop: (enabled) => {
        window.asteriskPet?.setAlwaysOnTop(enabled);
      },
      onLockClickThrough: () => {
        window.asteriskPet?.setClickThrough(true);
        petUi?.showNotice('🔒 防误触锁定', '已开启完全穿透锁定，可在右下角系统托盘随时解除哦。', '', 2800);
      },
      onResetBounds: () => {
        window.asteriskPet?.resetBounds();
      },
      onRequestQuit: () => {
        window.asteriskPet?.requestQuit();
      },
      onPomodoroStart: (label) => {
        petUi?.showNotice('🍅 诗音陪伴', `开始 ${label}！我会乖乖在旁边陪着你哦。`, '一緒に頑張ろうね。', 2600);
        particles?.burst('sparkle', window.innerWidth * 0.5, window.innerHeight * 0.28, 8);
      },
      onPomodoroFinish: (mode) => {
        particles?.celebrate();
        if (mode === 'focus') {
          const stats = petUi?.incrementStat('pomodoros');
          if (stats) savePatch({ stats });
          void voiceEngine?.playById('pomodoro_done');
        } else {
          void voiceEngine?.playById('greet_noon');
        }
      },
      onUiVisibilityChange: () => {
        refreshMouseIgnore();
      },
    });

    if (window.asteriskPet?.getSettings) {
      try {
        const saved = await window.asteriskPet.getSettings();
        if (typeof saved.followCursor === 'boolean') config.followCursor = saved.followCursor;
        if (typeof saved.expressionId === 'string') {
          config.expressionId = normalizeExpressionId(saved.expressionId);
          applyExpressionToTarget(config.expressionId);
        }
        if (typeof saved.volume === 'number') voiceEngine.setVolume(saved.volume);
        if (typeof saved.muted === 'boolean') voiceEngine.setMuted(saved.muted);
        if (typeof saved.autoChatter === 'boolean') voiceEngine.setAutoChatter(saved.autoChatter);
        if (typeof saved.screenWatch === 'boolean') screenWatchEnabled = saved.screenWatch;
        if (saved.screenWatchPace === 'active' || saved.screenWatchPace === 'normal' || saved.screenWatchPace === 'chill') {
          screenWatchPace = saved.screenWatchPace;
        }
        nextScreenPeekDelayMs = rollNextScreenPeekDelay(screenWatchPace);
        if (typeof saved.ambientSakura === 'boolean') particles?.setAmbientSakura(saved.ambientSakura);
        petUi.setState({
          expressionId: config.expressionId,
          sakura: particles?.isAmbientSakura() ?? false,
          muted: voiceEngine.isMuted(),
          volume: voiceEngine.getVolume(),
          autoChatter: voiceEngine.isAutoChatter(),
          screenWatch: screenWatchEnabled,
          screenWatchPace,
          followCursor: config.followCursor,
          alwaysOnTop: saved.alwaysOnTop ?? true,
          stats: saved.stats,
        });
      } catch {
        // 忽略
      }
    }

    const voices = await voiceEngine.loadManifest('./voices/voices.json');
    petUi.setVoices(voices);
    const noAutoGreet = new URLSearchParams(window.location.search).get('silent') === '1';
    if (voices.length > 0 && !noAutoGreet) {
      window.setTimeout(() => {
        if (!voiceEngine?.isSpeaking() && !quittingWithGoodbye) {
          void voiceEngine?.playTimeGreeting();
        }
      }, 1200);

      window.setInterval(async () => {
        if (!screenWatchEnabled || !voiceEngine || voiceEngine.isSpeaking() || quittingWithGoodbye) return;
        if (petUi?.isPomodoroFocusing() || !window.asteriskPet?.peekScreen) return;

        const now = Date.now();
        const elapsedSinceSpeak = now - lastSpeakAt;
        const switchCooldown = screenWatchPace === 'active' ? 45_000 : screenWatchPace === 'chill' ? 160_000 : 85_000;

        if (elapsedSinceSpeak >= nextScreenPeekDelayMs) {
          await peekAndComment(false);
          return;
        }

        if (elapsedSinceSpeak >= switchCooldown) {
          try {
            const info = await window.asteriskPet.peekScreen();
            if (info.category && info.category !== lastAutoScreenCategory && info.staySec >= 20) {
              await peekAndComment(false);
            }
          } catch {
            // 忽略
          }
        }
      }, 10_000);
    }

    window.__asteriskPetDebug = {
      playVoice: async (id) => {
        await voiceEngine?.playById(id);
      },
      openMenu: (view) => {
        if (view === null) petUi?.closeMenu();
        else petUi?.openMenu(view);
      },
      burst: (kind) => particles?.burst(kind, window.innerWidth * 0.5, window.innerHeight * 0.25, 14),
      setExpression: (id) => {
        config.expressionId = normalizeExpressionId(id);
        transientExprId = null;
        applyExpressionToTarget(config.expressionId);
        petUi?.setState({ expressionId: config.expressionId });
      },
      setAmbientSakura: (enabled) => {
        particles?.setAmbientSakura(enabled);
        petUi?.setState({ sakura: enabled });
      },
      startPomodoro: (sec) => petUi?.startPomodoro(sec, 'focus', '25 分钟专注'),
      forceSpeechFrame: async (id, openY = 0.26, ctx) => {
        const entry = voiceEngine?.getEntries().find((v) => v.id === id) || voiceEngine?.getEntries()[0];
        if (!entry) return;
        const expr = normalizeExpressionId(entry.expression || 'happy');
        transientExprId = expr;
        transientExprTimer = 30;
        applyExpressionToTarget(expr);
        petUi?.showSpeech(entry, ctx);
        petUi?.updateAudioLevel(0.75);
        debugMouthOverride = openY;
        const cx = window.innerWidth * 0.5;
        const headTopY = window.innerHeight * 0.21;
        particles?.burst(entry.particle || 'heart', cx - 68, headTopY + 18, 6);
        particles?.burst(entry.particle || 'heart', cx + 68, headTopY + 18, 6);
      },
      setLip: (openY, energy = 0) => {
        debugMouthOverride = openY;
        petUi?.updateAudioLevel(energy);
      },
      setGaze: (nx, ny) => {
        targetNX = Math.max(-1, Math.min(1, nx));
        targetNY = Math.max(-1, Math.min(1, ny));
      },
      setTouch: (ix, iy, iz, blush = 0, squint = 0) => {
        touchImpulseX = ix;
        touchImpulseY = iy;
        touchImpulseZ = iz;
        touchBlushBoost = blush;
        headpatSquint = squint;
      },
      hideSpeech: () => {
        debugMouthOverride = null;
        petUi?.finishSpeech(200);
      },
      celebrate: () => {
        particles?.celebrate();
      },
    };
  }

  // Wallpaper Engine 官方用户属性回调（完全保留兼容）
  window.wallpaperPropertyListener = {
    applyUserProperties(props) {
      if (props.followcursor) config.followCursor = Boolean(props.followcursor.value);
      if (props.sensitivity) config.sensitivity = Number(props.sensitivity.value) || 1.0;
      if (props.parallax) config.parallax = Number(props.parallax.value) || 1.0;
      if (props.windstrength) config.windStrength = Number(props.windstrength.value) || 0.7;
      if (props.charscale) config.charScale = Number(props.charscale.value) || 1.02;
      if (props.charoffsety) config.charOffsetY = Number(props.charoffsety.value) || -0.04;
      if (props.expression) {
        config.expressionId = normalizeExpressionId(String(props.expression.value || 'default'));
        transientExprId = null;
        applyExpressionToTarget(config.expressionId);
      }
      if (props.showflowers) config.showFlowers = Boolean(props.showflowers.value);
      if (props.showbutterflies) config.showButterflies = Boolean(props.showbutterflies.value);
      if (props.autoblink) {
        config.autoBlink = Boolean(props.autoblink.value);
        physicsConfig.autoBlink = config.autoBlink;
      }
    },
  };

  let pointerDownOnChar = false;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownZone: HitZone = 'body';
  let dragStarted = false;
  let rubDistance = 0;
  let lastRubParticleDist = 0;
  let rubHeadpatTriggered = false;
  let exprCycleIdx = 0;

  window.addEventListener('pointermove', (e) => {
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    targetNX = Math.max(-1, Math.min(1, nx));
    targetNY = Math.max(-1, Math.min(1, ny));

    if (MODE === 'pet' && window.asteriskPet) {
      const onUi = petUi ? petUi.isPointOnInteractiveUi(e.clientX, e.clientY) : false;
      const opaque = renderer.isOpaqueAtClientPoint(e.clientX, e.clientY, 16);
      sendIgnoreMouseDedup(!(onUi || opaque));

      if (pointerDownOnChar && !dragStarted) {
        const dx = e.clientX - pointerDownX;
        const dy = e.clientY - pointerDownY;
        const dist = Math.hypot(dx, dy);

        if (pointerDownZone === 'head' && !e.ctrlKey && Math.abs(dx) > Math.abs(dy) * 1.15) {
          rubDistance += Math.abs(e.movementX || 0);
          touchImpulseY = -6.5;
          touchImpulseZ = Math.max(-8, Math.min(8, dx * 0.16));
          touchBlushBoost = 0.65;
          headpatSquint = 1.0;

          if (rubDistance - lastRubParticleDist > 26) {
            lastRubParticleDist = rubDistance;
            particles?.burst('heart', e.clientX, e.clientY - 8, 2);
          }
          if (!rubHeadpatTriggered && rubDistance > 75) {
            rubHeadpatTriggered = true;
            const stats = petUi?.incrementStat('headpats');
            if (stats) savePatch({ stats });
            void voiceEngine?.playCategory('headpat');
          }
        } else if (dist > 9) {
          dragStarted = true;
          pointerDownOnChar = false;
          window.asteriskPet.startDrag();
        }
      }
    }
  });

  window.addEventListener('pointerleave', () => {
    if (MODE === 'wallpaper') {
      targetNX = 0;
      targetNY = 0;
    }
  });

  window.addEventListener('pointerdown', (e) => {
    if (MODE === 'pet') {
      if (petUi && petUi.isPointOnInteractiveUi(e.clientX, e.clientY)) {
        return;
      }
      if (petUi?.isMenuOpen()) {
        petUi.closeMenu();
        if (e.button === 0) return;
      }
    }

    // 右键呼出高颜值樱粉毛玻璃菜单（不再弹 Windows 灰色系统菜单）
    if (e.button === 2 && MODE === 'pet') {
      e.preventDefault();
      if (petUi?.isMenuOpen()) {
        petUi.closeMenu();
      } else {
        petUi?.openMenu('home');
      }
      return;
    }

    if (e.button === 0) {
      if (MODE === 'pet' && e.ctrlKey && window.asteriskPet) {
        window.asteriskPet.startDrag();
        return;
      }
      if (renderer.isOpaqueAtClientPoint(e.clientX, e.clientY, 20)) {
        if (MODE === 'pet') {
          const { mx, my } = clientToModelCoords(
            e.clientX,
            e.clientY,
            manifest.canvasWidth,
            manifest.canvasHeight,
            config.charScale,
            config.charOffsetY
          );
          pointerDownOnChar = true;
          pointerDownX = e.clientX;
          pointerDownY = e.clientY;
          pointerDownZone = detectHitZone(mx, my);
          dragStarted = false;
          rubDistance = 0;
          lastRubParticleDist = 0;
          rubHeadpatTriggered = false;
        } else {
          transientExprId = QUICK_EXPRESSIONS[exprCycleIdx % QUICK_EXPRESSIONS.length];
          exprCycleIdx++;
          transientExprTimer = 2.6;
          applyExpressionToTarget(transientExprId);
        }
      }
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (MODE !== 'pet' || e.button !== 0 || !pointerDownOnChar) return;
    const wasRubbed = rubHeadpatTriggered;
    const zone = pointerDownZone;
    pointerDownOnChar = false;
    headpatSquint = 0;

    if (dragStarted || wasRubbed) return;

    if (zone === 'head') {
      touchImpulseY = -8.5;
      touchImpulseZ = (Math.random() - 0.5) * 9;
      touchBlushBoost = 0.65;
      particles?.burst('heart', e.clientX, e.clientY - 12, 9);
      const stats = petUi?.incrementStat('headpats');
      if (stats) savePatch({ stats });
      void voiceEngine?.playCategory('headpat');
    } else if (zone === 'cheek_l' || zone === 'cheek_r') {
      const pushDir = zone === 'cheek_l' ? -1 : 1;
      touchImpulseX = pushDir * 13;
      touchImpulseZ = pushDir * 7;
      touchBlushBoost = 0.85;
      particles?.burst('sparkle', e.clientX, e.clientY, 10);
      const stats = petUi?.incrementStat('chats');
      if (stats) savePatch({ stats });
      void voiceEngine?.playCategory('poke_cheek');
    } else {
      touchImpulseY = 5.5;
      touchImpulseZ = (Math.random() - 0.5) * 6;
      particles?.burst('petal', e.clientX, e.clientY, 9);
      const stats = petUi?.incrementStat('chats');
      if (stats) savePatch({ stats });
      void voiceEngine?.playCategory('click');
    }
  });

  window.addEventListener('contextmenu', (e) => {
    if (MODE === 'pet') {
      e.preventDefault();
    }
  });

  if (MODE === 'pet' && window.asteriskPet) {
    window.addEventListener(
      'wheel',
      (e) => {
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.closest('#menu-body')) {
          return;
        }
        if (e.ctrlKey || renderer.isOpaqueAtClientPoint(e.clientX, e.clientY, 16)) {
          e.preventDefault();
          window.asteriskPet!.scaleBy(e.deltaY);
        }
      },
      { passive: false }
    );

    window.asteriskPet.onGlobalCursor((pos) => {
      targetNX = Math.max(-1, Math.min(1, pos.nx));
      targetNY = Math.max(-1, Math.min(1, pos.ny));
    });

    window.asteriskPet.onCommand((cmd) => {
      if (cmd.type === 'expression' && typeof cmd.value === 'string') {
        config.expressionId = normalizeExpressionId(cmd.value);
        transientExprId = null;
        applyExpressionToTarget(config.expressionId);
        petUi?.setState({ expressionId: config.expressionId });
      } else if (cmd.type === 'follow') {
        config.followCursor = Boolean(cmd.value);
        petUi?.setState({ followCursor: config.followCursor });
      } else if (cmd.type === 'play-voice' && typeof cmd.value === 'string') {
        void voiceEngine?.playById(cmd.value);
      } else if (cmd.type === 'random-chat') {
        void voiceEngine?.playRandomChat();
      } else if (cmd.type === 'peek-screen') {
        void peekAndComment(true);
      } else if (cmd.type === 'screen-watch' && cmd.value && typeof cmd.value === 'object') {
        const sw = cmd.value as { enabled?: boolean; pace?: ScreenWatchPace };
        if (typeof sw.enabled === 'boolean') screenWatchEnabled = sw.enabled;
        if (sw.pace === 'active' || sw.pace === 'normal' || sw.pace === 'chill') {
          screenWatchPace = sw.pace;
        }
        nextScreenPeekDelayMs = rollNextScreenPeekDelay(screenWatchPace);
        petUi?.setState({ screenWatch: screenWatchEnabled, screenWatchPace });
      } else if (cmd.type === 'volume' && typeof cmd.value === 'number') {
        voiceEngine?.setVolume(cmd.value);
        if (cmd.value > 0) voiceEngine?.setMuted(false);
        petUi?.setState({ volume: cmd.value, muted: cmd.value <= 0 });
      } else if (cmd.type === 'mute') {
        const m = Boolean(cmd.value);
        voiceEngine?.setMuted(m);
        petUi?.setState({ muted: m });
      } else if (cmd.type === 'auto-chatter') {
        const enabled = Boolean(cmd.value);
        voiceEngine?.setAutoChatter(enabled);
        petUi?.setState({ autoChatter: enabled });
      } else if (cmd.type === 'sakura') {
        const enabled = Boolean(cmd.value);
        particles?.setAmbientSakura(enabled);
        petUi?.setState({ sakura: enabled });
      } else if (cmd.type === 'pomodoro' && cmd.value && typeof cmd.value === 'object') {
        const p = cmd.value as { action: string; sec?: number; mode?: 'focus' | 'break'; label?: string };
        if (p.action === 'start') {
          petUi?.startPomodoro(p.sec || 1500, p.mode || 'focus', p.label);
        } else if (p.action === 'stop') {
          petUi?.stopPomodoro(true);
        }
      } else if (cmd.type === 'goodbye-quit') {
        quittingWithGoodbye = true;
        if (voiceEngine && !voiceEngine.isMuted() && voiceEngine.getEntries().some((v) => v.id === 'goodbye')) {
          void voiceEngine.playById('goodbye');
          window.setTimeout(() => window.asteriskPet?.notifyReadyToQuit(), 2800);
        } else {
          window.asteriskPet?.notifyReadyToQuit();
        }
      }
    });
  }

  let lastTime = performance.now();
  let elapsed = 0;

  function frame(now: number) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    if (transientExprId && !(voiceEngine && voiceEngine.isSpeaking())) {
      transientExprTimer -= dt;
      if (transientExprTimer <= 0) {
        transientExprId = null;
        applyExpressionToTarget(config.expressionId);
      }
    }

    const impulseDecay = Math.exp(-5.5 * dt);
    touchImpulseX *= impulseDecay;
    touchImpulseY *= impulseDecay;
    touchImpulseZ *= impulseDecay;
    touchBlushBoost *= Math.exp(-2.2 * dt);

    const followWeight = config.followCursor ? config.sensitivity : 0;
    const goalX = targetNX * followWeight;
    const goalY = targetNY * followWeight;
    const lerpK = 1 - Math.exp(-8.5 * dt);
    smoothNX += (goalX - smoothNX) * lerpK;
    smoothNY += (goalY - smoothNY) * lerpK;

    const wind = config.windStrength;
    const breeze = Math.sin(elapsed * 1.15) * 2.2 * wind + Math.sin(elapsed * 2.3 + 0.8) * 0.9 * wind;
    const idleNod = Math.sin(elapsed * 0.85) * 1.6;

    const exprLerp = 1 - Math.exp(-9.0 * dt);
    for (const k of Object.keys(currentParams) as ParamId[]) {
      currentParams[k] += (targetParams[k] - currentParams[k]) * exprLerp;
    }

    const input: ParamValues = { ...currentParams };
    input.ParamAngleX = Math.max(-24, Math.min(24, currentParams.ParamAngleX + smoothNX * 17.5 + breeze * 0.45 + touchImpulseX));
    input.ParamAngleY = Math.max(-18, Math.min(18, currentParams.ParamAngleY - smoothNY * 12.5 + idleNod + touchImpulseY));
    input.ParamAngleZ = Math.max(-14, Math.min(14, currentParams.ParamAngleZ - smoothNX * 5.2 + breeze * 0.65 + touchImpulseZ));
    input.ParamEyeBallX = Math.max(-1, Math.min(1, currentParams.ParamEyeBallX + smoothNX * 0.68));
    input.ParamEyeBallY = Math.max(-1, Math.min(1, currentParams.ParamEyeBallY - smoothNY * 0.52));
    input.ParamBodyAngleX = Math.max(-11, Math.min(11, currentParams.ParamBodyAngleX + smoothNX * 5.0 + breeze * 0.35 + touchImpulseX * 0.25));
    input.ParamBodyAngleZ = Math.max(-9, Math.min(9, currentParams.ParamBodyAngleZ - smoothNX * 3.0 + breeze * 0.5 + touchImpulseZ * 0.3));
    input.ParamCheek = Math.min(1, currentParams.ParamCheek + touchBlushBoost);

    if (headpatSquint > 0.1) {
      input.ParamEyeLOpen = Math.min(input.ParamEyeLOpen, 0.28);
      input.ParamEyeROpen = Math.min(input.ParamEyeROpen, 0.28);
      input.ParamEyeLSmile = Math.max(input.ParamEyeLSmile, 0.9);
      input.ParamEyeRSmile = Math.max(input.ParamEyeRSmile, 0.9);
    }

    if (MODE === 'pet' && voiceEngine) {
      const lip = voiceEngine.update(dt);
      if (debugMouthOverride !== null) {
        input.ParamMouthOpenY = debugMouthOverride;
        input.ParamMouthForm = 0.42;
        input.ParamMouthFunnel = 0.08;
        input.ParamMouthPucker = 0.04;
      } else if (lip.speaking) {
        input.ParamMouthOpenY = lip.openY;
        input.ParamMouthForm = lip.form;
        input.ParamMouthFunnel = lip.funnel;
        input.ParamMouthPucker = lip.pucker;
        petUi?.updateAudioLevel(lip.energy);
      }
    }

    const activeExpr = transientExprId || config.expressionId;
    const allowAutoBlink =
      headpatSquint < 0.1 && activeExpr !== 'happy' && activeExpr !== 'amused' && activeExpr !== 'sleepy';
    const liveParams = physics.update(dt, input, physicsConfig, allowAutoBlink);

    if (MODE === 'wallpaper') {
      const p = config.parallax;
      if (bgLayer) {
        bgLayer.style.transform = `translate3d(${(-smoothNX * 16 * p).toFixed(2)}px, ${(-smoothNY * 10 * p).toFixed(2)}px, 0) scale(1.06)`;
      }
      if (fgButterflies) {
        fgButterflies.style.display = config.showButterflies ? 'block' : 'none';
        const floatY = Math.sin(elapsed * 1.45) * 10;
        const floatX = Math.cos(elapsed * 0.9) * 8;
        fgButterflies.style.transform = `translate3d(${(smoothNX * 24 * p + floatX).toFixed(2)}px, ${(smoothNY * 14 * p + floatY).toFixed(2)}px, 0)`;
      }
      if (fgFlowers) {
        fgFlowers.style.display = config.showFlowers ? 'block' : 'none';
        fgFlowers.style.transform = `translate3d(${(smoothNX * 30 * p).toFixed(2)}px, ${(smoothNY * 14 * p).toFixed(2)}px, 0) scale(1.04)`;
      }
    }

    const renderOpts: RenderOptions = {
      showMeshWireframe: false,
      showPivots: false,
      showBounds: false,
      backgroundStyle: 'transparent',
      zoom: config.charScale,
      panX: 0,
      panY: config.charOffsetY,
    };
    renderer.render(liveParams, renderOpts);

    if (particles) {
      particles.update(dt);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('Asterisk Live2D 启动失败:', err);
});
