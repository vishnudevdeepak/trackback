/* PixelTear: reality tear -> dithered whiteout -> swap scene -> fade back.
   Adapted from pixeltear.js into typed TypeScript module. */

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface PixelTearOptions {
  onPeak?: () => void;
  x?: number;
  duration?: number;
  width?: number;
  hold?: number;
  out?: number;
  color?: string;
  pixel?: number;
}

interface TearEffect {
  dead?: boolean;
  res?: () => void;
  update: (dt: number) => void;
  draw: () => void;
}

class PixelTearRunner {
  private cv: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private wc: HTMLCanvasElement | null = null;
  private wctx: CanvasRenderingContext2D | null = null;
  private W = 0;
  private H = 0;
  private px = 5;
  private fx: TearEffect[] = [];
  private raf = 0;
  private last = 0;
  private reduce = false;
  private inited = false;

  private init(o: PixelTearOptions): void {
    if (this.inited) {
      if (o.pixel && o.pixel !== this.px) {
        this.px = o.pixel;
        this.resize();
      }
      return;
    }
    this.inited = true;
    this.px = o.pixel || 5;
    this.reduce = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    const cv = document.createElement('canvas');
    cv.style.cssText =
      'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;image-rendering:pixelated;image-rendering:crisp-edges;z-index:100;';
    document.body.appendChild(cv);
    this.cv = cv;
    this.ctx = cv.getContext('2d');
    const wc = document.createElement('canvas');
    this.wc = wc;
    this.wctx = wc.getContext('2d');
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize(): void {
    if (!this.cv || !this.wc) return;
    this.W = Math.max(1, Math.ceil(window.innerWidth / this.px));
    this.H = Math.max(1, Math.ceil(window.innerHeight / this.px));
    this.cv.width = this.wc.width = this.W;
    this.cv.height = this.wc.height = this.H;
  }

  private add(e: TearEffect): Promise<void> {
    this.fx.push(e);
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame((now) => this.loop(now));
    }
    return new Promise((r) => {
      e.res = r;
    });
  }

  private loop(now: number): void {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.ctx) this.ctx.clearRect(0, 0, this.W, this.H);
    for (const e of this.fx) {
      e.update(dt);
      e.draw();
    }
    this.fx = this.fx.filter((e) => {
      if (e.dead) {
        e.res?.();
        return false;
      }
      return true;
    });
    this.raf = this.fx.length ? requestAnimationFrame((t) => this.loop(t)) : 0;
  }

  private whiteFx(o: {
    inTime?: number;
    hold?: number;
    out?: number;
    onPeak?: () => void;
    color?: string;
  }) {
    const k = this.reduce ? 2 : 1;
    const I = (o.inTime ?? 0.35) * k;
    const Hd = (o.hold ?? 0.16) * k;
    const O = (o.out ?? 0.55) * k;
    const hex = (o.color || '#ffffff').slice(1);
    const c = parseInt(hex, 16);
    const col =
      ((255 << 24) | ((c & 255) << 16) | (((c >> 8) & 255) << 8) | ((c >> 16) & 255)) >>> 0;
    let img: ImageData | null = null;
    const e: TearEffect & { t: number; a: number; peaked: boolean } = {
      t: 0,
      a: 0,
      peaked: false,
      update: (dt: number) => {
        e.t += dt;
        const t = e.t;
        if (t < I) e.a = t / I;
        else if (t < I + Hd) {
          e.a = 1;
          if (!e.peaked) {
            e.peaked = true;
            o.onPeak?.();
          }
        } else {
          e.a = 1 - (t - I - Hd) / O;
          if (t >= I + Hd + O) e.dead = true;
        }
      },
      draw: () => {
        if (!this.ctx || !this.wctx || !this.wc) return;
        const a = e.a;
        if (a <= 0) return;
        if (a >= 1) {
          this.ctx.fillStyle = o.color || '#ffffff';
          this.ctx.fillRect(0, 0, this.W, this.H);
          return;
        }
        if (!img || img.width !== this.W || img.height !== this.H) {
          img = this.wctx.createImageData(this.W, this.H);
        }
        const u = new Uint32Array(img.data.buffer);
        u.fill(0);
        for (let y = 0; y < this.H; y++) {
          for (let x = 0; x < this.W; x++) {
            if (a > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) u[y * this.W + x] = col;
          }
        }
        this.wctx.putImageData(img, 0, 0);
        this.ctx.drawImage(this.wc, 0, 0);
      },
    };
    return e;
  }

  private tearFx(x0: number, o: PixelTearOptions): TearEffect & { woP: Promise<void> | null } {
    const dur = o.duration ?? 0.95;
    const y0 = this.H * (0.35 + Math.random() * 0.3);
    const lean = (Math.random() - 0.5) * 0.5;
    const maxW = this.W * 0.12 * (o.width ?? 1);
    const jx: number[] = [];
    let j = 0;
    const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
    const eo = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
    const hs = (x: number, y: number) => {
      let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };

    for (let y = 0; y < this.H; y++) {
      if (Math.random() < 0.5) j += Math.random() < 0.5 ? -1 : 1;
      j = clamp(j, -6, 6);
      jx[y] = j;
    }
    const path = (y: number) =>
      Math.round(x0 + lean * (y - this.H / 2) + jx[clamp(y | 0, 0, this.H - 1)]);
    const br: Array<{ sy: number; pts: Array<[number, number]> }> = [];
    for (let i = 0; i < 4; i++) {
      const sy = Math.floor(Math.random() * this.H);
      const dir = Math.random() < 0.5 ? -1 : 1;
      const len = 10 + ((Math.random() * 30) | 0);
      const pts: Array<[number, number]> = [];
      let by = sy;
      for (let k = 0; k < len; k++) {
        if (Math.random() < 0.4) by += Math.random() < 0.5 ? -1 : 1;
        pts.push([path(sy) + dir * k, by]);
      }
      br.push({ sy, pts });
    }

    let t = 0;
    let wo: (TearEffect & { peaked: boolean }) | null = null;
    const e: TearEffect & { woP: Promise<void> | null } = {
      woP: null,
      update: (dt: number) => {
        t += dt;
        if (!wo && t >= dur * 0.65) {
          wo = this.whiteFx({
            inTime: 0.35,
            hold: o.hold ?? 0.16,
            out: o.out ?? 0.55,
            onPeak: o.onPeak,
            color: o.color,
          });
          e.woP = this.add(wo);
        }
        if (wo && wo.peaked) e.dead = true;
      },
      draw: () => {
        if (!this.ctx) return;
        const ctx = this.ctx;
        const tick = (t * 18) | 0;
        const R = eo(t / (dur * 0.3)) * this.H;
        const w = eo((t - dur * 0.25) / (dur * 0.7));
        const ya = Math.max(0, Math.ceil(y0 - R));
        const yb = Math.min(this.H - 1, Math.floor(y0 + R));
        for (let y = ya; y <= yb; y++) {
          const cx = path(y);
          const prof = clamp(1 - Math.abs(y - y0) / (this.H * 0.75), 0.12, 1);
          const h = Math.round(w * maxW * prof + (w > 0 ? hs(y, tick) * w * 2 : 0));
          for (let k = 1; k <= 6; k++) {
            if ((y + k) % 2) continue;
            ctx.globalAlpha = 0.22 * (1 - k / 7) * (0.3 + w);
            ctx.fillStyle = '#bfefff';
            ctx.fillRect(cx - h - 2 - k, y, 1, 1);
            ctx.fillRect(cx + h + 2 + k, y, 1, 1);
          }
          ctx.globalAlpha = 1;
          if (hs(y, tick) > 0.35) {
            ctx.fillStyle = '#ff2bd6';
            ctx.fillRect(cx - h - 2, y, 2, 1);
          }
          if (hs(y + 99, tick) > 0.35) {
            ctx.fillStyle = '#00e5ff';
            ctx.fillRect(cx + h + 1, y, 2, 1);
          }
          ctx.fillStyle = '#9be7ff';
          ctx.fillRect(cx - h - 1, y, 1, 1);
          ctx.fillRect(cx + h + 1, y, 1, 1);
          ctx.fillStyle = w > 0.2 && y % 5 === 0 ? '#c8f6ff' : '#ffffff';
          ctx.fillRect(cx - h, y, 2 * h + 1, 1);
        }
        const sh = clamp((t - 0.15) / (dur * 0.4), 0, 1);
        for (const b of br) {
          if (Math.abs(b.sy - y0) > R) continue;
          const n = Math.floor(b.pts.length * sh);
          for (let i = 0; i < n; i++) {
            const p = b.pts[i];
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(p[0], p[1], 1, 1);
            if (hs(p[0], p[1]) > 0.5) {
              ctx.globalAlpha = 0.6;
              ctx.fillStyle = '#00e5ff';
              ctx.fillRect(p[0], p[1] + 1, 1, 1);
              ctx.globalAlpha = 1;
            }
          }
        }
      },
    };
    return e;
  }

  public play(o: PixelTearOptions = {}): Promise<void> {
    this.init(o);
    const e = this.tearFx((o.x ?? window.innerWidth / 2) / this.px, o);
    return this.add(e).then(() => e.woP ?? undefined);
  }
}

export const pixelTear = new PixelTearRunner();
