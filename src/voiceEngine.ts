/**
 * 诗音语音播放与 Web Audio 实时音频口型同步（Audio LipSync）引擎
 * - 加载 ./voices/voices.json 语音清单（支持 Shion-v2Pro 合成与原游戏录音彩蛋）
 * - 通过 AnalyserNode 逐帧提取 RMS 振幅与频谱重心，平滑驱动 2K 口腔张合与 A/I/U/E/O 口型变化
 * - 统一管理早/午/晚/深夜时段问候、空闲自动陪伴、音量与静音状态
 */

import type { ParticleKind } from './particles';

export interface VoiceEntry {
  id: string;
  category: string;
  title: string;
  ja: string;
  zh: string;
  expression: string;
  particle: ParticleKind;
  src: string;
  source: 'original_game_voice' | 'shion_v2pro_tts' | string;
}

export interface LipSyncFrame {
  speaking: boolean;
  openY: number;
  form: number;
  funnel: number;
  pucker: number;
  energy: number;
}

export interface VoiceCallbacks {
  onSpeakStart?: (entry: VoiceEntry) => void;
  onSpeakEnd?: (entry: VoiceEntry) => void;
}

export class ShionVoiceEngine {
  private entries: VoiceEntry[] = [];
  private audio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private timeData: Uint8Array | null = null;
  private freqData: Uint8Array | null = null;

  private currentEntry: VoiceEntry | null = null;
  private speaking = false;
  private volume = 0.85;
  private muted = false;
  private autoChatter = true;
  private lastPlayedByCategory = new Map<string, string>();
  private lastPlayedAnyId = '';

  // 口型平滑包络状态
  private smoothOpen = 0;
  private smoothForm = 0.25;
  private smoothFunnel = 0;
  private smoothPucker = 0;
  private smoothEnergy = 0;
  private fallbackPhase = 0;
  private analyserHealthy = false;
  private callbacks: VoiceCallbacks;

  // 自动陪伴计时
  private idleTimer = 0;
  private nextIdleDelay = 165; // 首次约 2.7 分钟后轻声陪伴

  constructor(callbacks: VoiceCallbacks = {}) {
    this.callbacks = callbacks;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = this.volume;

    this.audio.addEventListener('ended', () => {
      const finished = this.currentEntry;
      this.speaking = false;
      this.currentEntry = null;
      if (finished && this.callbacks.onSpeakEnd) {
        this.callbacks.onSpeakEnd(finished);
      }
    });

    this.audio.addEventListener('error', () => {
      const failed = this.currentEntry;
      this.speaking = false;
      this.currentEntry = null;
      if (failed && this.callbacks.onSpeakEnd) {
        this.callbacks.onSpeakEnd(failed);
      }
    });
  }

  async loadManifest(url = './voices/voices.json'): Promise<VoiceEntry[]> {
    try {
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = (await res.json()) as VoiceEntry[];
      if (Array.isArray(data)) {
        this.entries = data;
      }
    } catch {
      this.entries = [];
    }
    return this.entries;
  }

  getEntries(): VoiceEntry[] {
    return this.entries;
  }

  getCurrentEntry(): VoiceEntry | null {
    return this.speaking ? this.currentEntry : null;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.applyGain();
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setAutoChatter(enabled: boolean): void {
    this.autoChatter = enabled;
    if (enabled) {
      this.resetIdleTimer();
    }
  }

  isAutoChatter(): boolean {
    return this.autoChatter;
  }

  resetIdleTimer(): void {
    this.idleTimer = 0;
    // 2.5 ~ 4.2 分钟之间自然随机间隔
    this.nextIdleDelay = 150 + Math.random() * 100;
  }

  private ensureAudioGraph(): void {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
      return;
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(this.audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;
      const gain = ctx.createGain();
      source.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      this.audioCtx = ctx;
      this.analyser = analyser;
      this.gainNode = gain;
      this.timeData = new Uint8Array(analyser.fftSize);
      this.freqData = new Uint8Array(analyser.frequencyBinCount);
      this.analyserHealthy = true;
      this.applyGain();
    } catch {
      this.analyserHealthy = false;
    }
  }

  private applyGain(): void {
    const effective = this.muted ? 0 : this.volume;
    if (this.gainNode && this.audioCtx) {
      this.audio.volume = 1;
      this.gainNode.gain.setTargetAtTime(effective, this.audioCtx.currentTime, 0.02);
    } else {
      this.audio.volume = effective;
    }
  }

  /** 按 ID 精准播放一条诗音语音 */
  async playById(id: string): Promise<VoiceEntry | null> {
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return null;
    await this.playEntry(entry);
    return entry;
  }

  /** 按分类随机播放（避免连续重复同一句） */
  async playCategory(category: string): Promise<VoiceEntry | null> {
    const pool = this.entries.filter((e) => e.category === category);
    if (pool.length === 0) return null;
    const prev = this.lastPlayedByCategory.get(category);
    const candidates = pool.length > 1 ? pool.filter((e) => e.id !== prev) : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    this.lastPlayedByCategory.set(category, chosen.id);
    await this.playEntry(chosen);
    return chosen;
  }

  /** 按系统当前时间播放早/午/晚/深夜问候 */
  async playTimeGreeting(): Promise<VoiceEntry | null> {
    const hour = new Date().getHours();
    let id = 'greet_noon';
    if (hour >= 5 && hour < 11) id = 'greet_morning';
    else if (hour >= 11 && hour < 17) id = 'greet_noon';
    else if (hour >= 17 && hour < 22) id = 'greet_evening';
    else id = 'greet_night';
    return this.playById(id);
  }

  /** 随机聊一句（排除告别语与番茄钟完成语，优先日常和原声彩蛋） */
  async playRandomChat(): Promise<VoiceEntry | null> {
    const pool = this.entries.filter((e) => e.category !== 'goodbye' && e.category !== 'pomodoro');
    if (pool.length === 0) return null;
    const candidates = pool.length > 1 ? pool.filter((e) => e.id !== this.lastPlayedAnyId) : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    await this.playEntry(chosen);
    return chosen;
  }

  stop(): void {
    const prev = this.currentEntry;
    this.audio.pause();
    this.audio.currentTime = 0;
    this.speaking = false;
    this.currentEntry = null;
    if (prev && this.callbacks.onSpeakEnd) {
      this.callbacks.onSpeakEnd(prev);
    }
  }

  private async playEntry(entry: VoiceEntry): Promise<void> {
    this.ensureAudioGraph();
    this.applyGain();

    this.audio.pause();
    this.audio.src = entry.src;
    this.audio.currentTime = 0;
    this.currentEntry = entry;
    this.lastPlayedAnyId = entry.id;
    this.speaking = true;
    this.fallbackPhase = 0;
    this.resetIdleTimer();

    if (this.callbacks.onSpeakStart) {
      this.callbacks.onSpeakStart(entry);
    }

    try {
      await this.audio.play();
    } catch {
      // 某些环境首次自动播报若无用户手势，静音或延时兜底但不崩溃
      this.speaking = false;
      this.currentEntry = null;
      if (this.callbacks.onSpeakEnd) {
        this.callbacks.onSpeakEnd(entry);
      }
    }
  }

  /** 每帧更新自动陪伴计时器与实时 Web Audio 口型参数 */
  update(dt: number): LipSyncFrame {
    // 空闲自动陪伴
    if (this.autoChatter && !this.speaking && this.entries.length > 0) {
      this.idleTimer += dt;
      if (this.idleTimer >= this.nextIdleDelay) {
        this.resetIdleTimer();
        void this.playCategory('idle');
      }
    }

    let targetOpen = 0;
    let targetForm = 0.25;
    let targetFunnel = 0;
    let targetPucker = 0;
    let instantEnergy = 0;

    if (this.speaking && !this.audio.paused) {
      this.fallbackPhase += dt;
      let gotRealSignal = false;

      if (this.analyserHealthy && this.analyser && this.timeData && this.freqData) {
        this.analyser.getByteTimeDomainData(this.timeData);
        this.analyser.getByteFrequencyData(this.freqData);

        let sumSq = 0;
        for (let i = 0; i < this.timeData.length; i++) {
          const v = (this.timeData[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / this.timeData.length);

        // 分频带估算元音形状：低频(2..10)偏 O/U，中频(10..34)偏 A/E，高频(34..72)偏 I/S
        let lowBand = 0;
        let midBand = 0;
        let highBand = 0;
        for (let i = 2; i < 10; i++) lowBand += this.freqData[i];
        for (let i = 10; i < 34; i++) midBand += this.freqData[i];
        for (let i = 34; i < Math.min(72, this.freqData.length); i++) highBand += this.freqData[i];
        lowBand /= 8 * 255;
        midBand /= 24 * 255;
        highBand /= 38 * 255;

        const totalSpec = lowBand + midBand + highBand;
        if (rms > 0.004 || totalSpec > 0.01) {
          gotRealSignal = true;
          // 诗音优雅柔和口型曲线：克制的小幅樱桃小口微张，最大张口严格限制在 0.38 以内
          const boosted = Math.max(0, (rms - 0.018) * 3.1);
          instantEnergy = Math.min(1, Math.pow(boosted, 0.88));
          targetOpen = Math.min(0.38, instantEnergy * 0.38);

          const ratioLow = lowBand / (totalSpec + 0.001);
          const ratioMid = midBand / (totalSpec + 0.001);
          const ratioHigh = highBand / (totalSpec + 0.001);

          // 保持原作温柔微笑弧度，轻微点缀圆唇与嘴角变化，绝不夸张咧嘴
          targetFunnel = Math.min(0.28, Math.max(0, (ratioLow - 0.38) * 1.1) * instantEnergy);
          targetPucker = Math.min(0.2, Math.max(0, (ratioLow - 0.45) * 0.9) * instantEnergy);
          targetForm = 0.28 + (ratioHigh * 0.28 + ratioMid * 0.14 - ratioLow * 0.18) * Math.max(0.2, instantEnergy);
          targetForm = Math.max(0.12, Math.min(0.56, targetForm));
        }
      }

      // 若静音播放或某些音频上下文受限时，维持柔和微启的微笑说话节奏
      if (!gotRealSignal && this.muted) {
        const wave =
          Math.max(0, Math.sin(this.fallbackPhase * 10.5) * 0.5 + 0.35) *
          (0.6 + 0.4 * Math.sin(this.fallbackPhase * 4.1));
        instantEnergy = wave;
        targetOpen = wave * 0.3;
        targetForm = 0.3 + Math.sin(this.fallbackPhase * 5.8) * 0.12;
        targetFunnel = Math.max(0, Math.sin(this.fallbackPhase * 4.9 - 1.1)) * 0.16;
        targetPucker = targetFunnel * 0.4;
      }
    }

    // 柔和流畅的开合滤波，让诗音轻声细语时嘴型细腻自然
    const openRate = targetOpen > this.smoothOpen ? 22 : 14;
    const kOpen = 1 - Math.exp(-openRate * dt);
    const kShape = 1 - Math.exp(-15 * dt);

    this.smoothOpen += (targetOpen - this.smoothOpen) * kOpen;
    this.smoothForm += (targetForm - this.smoothForm) * kShape;
    this.smoothFunnel += (targetFunnel - this.smoothFunnel) * kShape;
    this.smoothPucker += (targetPucker - this.smoothPucker) * kShape;
    this.smoothEnergy += (instantEnergy - this.smoothEnergy) * kOpen;

    if (!this.speaking && this.smoothOpen < 0.01) {
      this.smoothOpen = 0;
    }

    return {
      speaking: this.speaking || this.smoothOpen > 0.02,
      openY: this.smoothOpen,
      form: this.smoothForm,
      funnel: this.smoothFunnel,
      pucker: this.smoothPucker,
      energy: this.smoothEnergy,
    };
  }
}
