/**
 * 诗音独立桌宠 · 高 DPI 透明粒子特效层
 * 支持樱花花瓣（petal）、柔和爱心（heart）、四芒星芒（sparkle）以及可选的环境微飘樱氛围。
 */

export type ParticleKind = 'petal' | 'heart' | 'sparkle';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
  phase: number;
  color: string;
  alphaScale: number;
}

const PETAL_COLORS = ['#ffd1e1', '#ffb7d0', '#ffe3ec', '#f9a8c9'];
const HEART_COLORS = ['#ff6b9d', '#ff85b3', '#ff5c8a', '#ffa3c7'];
const SPARKLE_COLORS = ['#fff2a8', '#ffd8e8', '#c8ecff', '#ffffff'];

export class PetParticleSystem {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private ambientEnabled = false;
  private ambientAccum = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建粒子 2D 上下文');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  setAmbientSakura(enabled: boolean): void {
    this.ambientEnabled = enabled;
  }

  isAmbientSakura(): boolean {
    return this.ambientEnabled;
  }

  /** 在指定屏幕坐标爆发一组精致粒子 */
  burst(kind: ParticleKind, x: number, y: number, count = 10): void {
    if (this.particles.length > 90) {
      this.particles.splice(0, this.particles.length - 70);
    }
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.55;
      if (kind === 'heart') {
        const speed = 26 + Math.random() * 44;
        this.particles.push({
          kind: 'heart',
          x: x + (Math.random() - 0.5) * 34,
          y: y + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * speed * 0.65,
          vy: -38 - Math.random() * 52,
          size: 7 + Math.random() * 7,
          rot: (Math.random() - 0.5) * 0.45,
          vrot: (Math.random() - 0.5) * 1.4,
          life: 0,
          maxLife: 1.25 + Math.random() * 0.65,
          phase: Math.random() * Math.PI * 2,
          color: HEART_COLORS[i % HEART_COLORS.length],
          alphaScale: 0.92,
        });
      } else if (kind === 'sparkle') {
        const speed = 32 + Math.random() * 68;
        this.particles.push({
          kind: 'sparkle',
          x: x + (Math.random() - 0.5) * 26,
          y: y + (Math.random() - 0.5) * 26,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18,
          size: 5 + Math.random() * 6.5,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 3.4,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
          color: SPARKLE_COLORS[i % SPARKLE_COLORS.length],
          alphaScale: 0.95,
        });
      } else {
        const speed = 22 + Math.random() * 48;
        this.particles.push({
          kind: 'petal',
          x: x + (Math.random() - 0.5) * 44,
          y: y + (Math.random() - 0.5) * 24,
          vx: Math.cos(angle) * speed * 0.8 + 12,
          vy: -24 + Math.sin(angle) * speed * 0.45,
          size: 6 + Math.random() * 5.5,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 2.8,
          life: 0,
          maxLife: 2.1 + Math.random() * 1.2,
          phase: Math.random() * Math.PI * 2,
          color: PETAL_COLORS[i % PETAL_COLORS.length],
          alphaScale: 0.88,
        });
      }
    }
  }

  /** 番茄钟完成或彩蛋时刻的漫天庆祝粒子 */
  celebrate(): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.34;
    this.burst('heart', cx, cy, 14);
    this.burst('petal', cx, cy - 20, 18);
    this.burst('sparkle', cx, cy + 10, 12);
  }

  update(dt: number): void {
    // 环境微飘樱：克制轻盈，每 0.65s 飘落 1 片柔和樱瓣
    if (this.ambientEnabled) {
      this.ambientAccum += dt;
      if (this.ambientAccum >= 0.65) {
        this.ambientAccum = 0;
        if (this.particles.length < 36) {
          this.particles.push({
            kind: 'petal',
            x: Math.random() * this.width,
            y: -14,
            vx: -10 + Math.random() * 24,
            vy: 26 + Math.random() * 24,
            size: 5 + Math.random() * 4.5,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 1.8,
            life: 0,
            maxLife: 5.5 + Math.random() * 2.5,
            phase: Math.random() * Math.PI * 2,
            color: PETAL_COLORS[Math.floor(Math.random() * PETAL_COLORS.length)],
            alphaScale: 0.62,
          });
        }
      }
    }

    if (this.particles.length === 0) {
      return;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife || p.y > this.height + 24) {
        this.particles.splice(i, 1);
        continue;
      }

      const progress = p.life / p.maxLife;
      if (p.kind === 'petal') {
        const sway = Math.sin(p.life * 2.6 + p.phase) * 26;
        p.vx += (sway - p.vx) * Math.min(1, dt * 1.4);
        p.vy = Math.min(62, p.vy + 34 * dt);
      } else if (p.kind === 'heart') {
        p.vx *= Math.pow(0.94, dt * 60);
        p.vy += 12 * dt;
        p.x += Math.sin(p.life * 4.2 + p.phase) * 14 * dt;
      } else {
        p.vx *= Math.pow(0.92, dt * 60);
        p.vy *= Math.pow(0.92, dt * 60);
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;

      const fadeIn = Math.min(1, progress / 0.14);
      const fadeOut = Math.max(0, 1 - Math.max(0, (progress - 0.62) / 0.38));
      const alpha = fadeIn * fadeOut * p.alphaScale;
      if (alpha <= 0.01) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === 'heart') {
        this.drawHeart(ctx, p.size, p.color);
      } else if (p.kind === 'sparkle') {
        const pulse = 0.72 + 0.28 * Math.sin(p.life * 14 + p.phase);
        this.drawSparkle(ctx, p.size * pulse, p.color);
      } else {
        const tilt = 0.55 + 0.45 * Math.abs(Math.cos(p.life * 2.4 + p.phase));
        ctx.scale(1, tilt);
        this.drawPetal(ctx, p.size, p.color);
      }

      ctx.restore();
    }

    if (this.particles.length === 0) {
      ctx.clearRect(0, 0, this.width, this.height);
    }
  }

  private drawHeart(ctx: CanvasRenderingContext2D, s: number, color: string): void {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.35);
    ctx.bezierCurveTo(-s * 0.95, -s * 0.35, -s * 0.55, -s * 1.1, 0, -s * 0.42);
    ctx.bezierCurveTo(s * 0.55, -s * 1.1, s * 0.95, -s * 0.35, 0, s * 0.35);
    ctx.closePath();
    ctx.fill();
  }

  private drawPetal(ctx: CanvasRenderingContext2D, s: number, color: string): void {
    const grad = ctx.createRadialGradient(0, -s * 0.2, s * 0.1, 0, 0, s);
    grad.addColorStop(0, '#fff7fa');
    grad.addColorStop(1, color);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.78, -s * 0.65, s * 0.75, s * 0.55, 0, s * 0.95);
    ctx.bezierCurveTo(-s * 0.75, s * 0.55, -s * 0.78, -s * 0.65, 0, -s);
    ctx.closePath();
    ctx.fill();
  }

  private drawSparkle(ctx: CanvasRenderingContext2D, s: number, color: string): void {
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI / 2) * i;
      const ox = Math.cos(a) * s;
      const oy = Math.sin(a) * s;
      const ix = Math.cos(a + Math.PI / 4) * s * 0.24;
      const iy = Math.sin(a + Math.PI / 4) * s * 0.24;
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
      ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.fill();
  }
}
