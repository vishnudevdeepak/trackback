const TEXT_LINES = [
  'Three weeks since the alley. I still hear the kid.',
  '“Random mugging. Close it.” The captain didn’t even sit down.',
  'Then someone left a tape on my desk. No name. No note.',
  'Two shots. One crying child. And a lamp that died on cue.',
  'The tape flickered. It felt like it was waiting for me.',
];

export class ProloguePlayer {
  private readonly x: CanvasRenderingContext2D;
  private readonly onComplete: () => void;

  private readonly bg: HTMLImageElement;
  private readonly dt: HTMLImageElement;
  private loadedCount = 0;

  private slideIndex = 0;
  private slideStartMs = performance.now();
  private active = false;
  private completed = false;

  constructor(canvas: HTMLCanvasElement, onComplete: () => void) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for prologue canvas');
    this.x = ctx;
    this.onComplete = onComplete;

    this.bg = new Image();
    this.dt = new Image();

    const onLoad = (): void => {
      this.loadedCount += 1;
      if (this.loadedCount === 2) {
        this.slideStartMs = performance.now();
      }
    };
    this.bg.onload = onLoad;
    this.dt.onload = onLoad;
    this.bg.src = '/assets/backdrop-right.jpg';
    this.dt.src = '/assets/detective_sheet.png';
  }

  start(): void {
    this.slideIndex = 0;
    this.slideStartMs = performance.now();
    this.active = true;
    this.completed = false;
  }

  stop(): void {
    this.active = false;
  }

  isActive(): boolean {
    return this.active;
  }

  go(index: number): void {
    this.slideIndex = Math.max(0, Math.min(TEXT_LINES.length - 1, index));
    this.slideStartMs = performance.now();
  }

  next(): void {
    if (!this.active) return;
    if (this.slideIndex >= TEXT_LINES.length - 1) {
      this.finish();
    } else {
      this.go(this.slideIndex + 1);
    }
  }

  prev(): void {
    if (!this.active) return;
    this.go(this.slideIndex - 1);
  }

  restart(): void {
    if (!this.active) return;
    this.go(0);
  }

  finish(): void {
    if (this.completed) return;
    this.completed = true;
    this.active = false;
    this.onComplete();
  }

  private rect(c: string, a: number, b: number, w: number, h: number): void {
    this.x.fillStyle = c;
    this.x.fillRect(a, b, w, h);
  }

  private who(row: number, fr: number, px: number, py: number, s: number, flip: number): void {
    if (!this.dt.complete || !this.dt.naturalWidth) return;
    const x = this.x;
    x.save();
    x.translate(px, py);
    x.scale(flip, 1);
    x.drawImage(this.dt, fr * 64, row * 64, 64, 64, -32 * s, -61 * s, 64 * s, 64 * s);
    x.restore();
  }

  private office(t: number): void {
    this.rect('#0d1416', 0, 0, 1600, 573);
    this.rect('#1b2a30', 1080, 60, 340, 250);
    for (let i = 0; i < 70; i++) {
      this.rect('#4d6b73', 1085 + ((i * 53) % 325), 62 + ((i * 97 + t * 260) % 225), 2, 18);
    }
    this.rect('#0d1416', 1246, 60, 8, 250);
    this.rect('#0d1416', 1080, 180, 340, 8);
    this.rect('#070a0b', 0, 480, 1600, 93);
  }

  private desk(): void {
    this.rect('#3a2517', 520, 390, 520, 22);
    this.rect('#24170f', 545, 412, 26, 90);
    this.rect('#24170f', 990, 412, 26, 90);
    this.rect('#c9892f', 600, 330, 70, 26);
    this.rect('#24170f', 630, 356, 10, 34);
    const g = this.x.createRadialGradient(635, 360, 10, 635, 360, 260);
    g.addColorStop(0, 'rgba(255,170,60,.35)');
    g.addColorStop(1, 'rgba(255,170,60,0)');
    this.x.fillStyle = g;
    this.x.fillRect(375, 100, 520, 520);
  }

  private tv(t: number, a: number, b: number, w: number, h: number): void {
    const x = this.x;
    this.rect('#222a2c', a - 16, b - 16, w + 32, h + 32);
    if (this.bg.complete && this.bg.naturalWidth) {
      x.filter = 'grayscale(1) brightness(1.7)';
      x.drawImage(this.bg, 0, 0, this.bg.naturalWidth, this.bg.naturalHeight, a, b, w, h);
      x.filter = 'none';
    } else {
      this.rect('#101618', a, b, w, h);
    }
    for (let y = b; y < b + h; y += 5) {
      this.rect('rgba(0,0,0,.35)', a, y, w, 2);
    }
    for (let i = 0; i < 90; i++) {
      this.rect('rgba(255,255,255,.25)', a + Math.random() * w, b + Math.random() * h, 3, 2);
    }
    this.rect('rgba(255,255,255,.08)', a, b + ((t * 90) % h), w, 10);
    x.fillStyle = '#fff';
    x.font = '18px monospace';
    x.textAlign = 'left';
    x.fillText('CAM 01  23:47:' + (10 + (Math.floor(t) % 50)), a + 10, b + 24);
  }

  private wrap(s: string): string[] {
    const w = s.split(' ');
    const lines = [''];
    for (const k of w) {
      const i = lines.length - 1;
      if (this.x.measureText(lines[i] + k).width > 1350) {
        lines.push(k + ' ');
      } else {
        lines[i] += k + ' ';
      }
    }
    return lines;
  }

  update(): void {
    if (!this.active) return;

    const x = this.x;
    const t = (performance.now() - this.slideStartMs) / 1000;
    const idle = Math.floor(t * 3) % 4;

    x.imageSmoothingEnabled = false;

    if (this.slideIndex === 0) {
      this.office(t);
      this.desk();
      this.who(0, idle, 800, 505, 4, -1);
    } else if (this.slideIndex === 1) {
      this.office(t);
      this.desk();
      this.who(0, idle, 900, 505, 4, -1);
      const a = Math.min(1, t / 0.8);
      this.rect('#b89a62', 300 + 450 * a, 368, 130, 22);
      this.rect('#8f2b22', 325 + 450 * a, 372, 50, 8);
    } else if (this.slideIndex === 2) {
      this.office(t);
      this.desk();
      this.who(0, idle, 900, 505, 4, -1);
      this.rect('#111', 740, 362, 100, 28);
      this.rect('#ddd', 755, 370, 70, 8);
    } else if (this.slideIndex === 3) {
      this.office(t);
      this.tv(t, 430, 70, 740, 330);
      this.who(0, idle, 300, 520, 5, 1);
    } else {
      this.office(t);
      const z = Math.min(1, t / 3);
      const w = 740 + 260 * z;
      const h = (w * 330) / 740;
      this.tv(t, 800 - w / 2, 235 - h / 2, w, h);
      const p = Math.min(1, t / 2.5);
      this.who(p < 1 ? 1 : 0, p < 1 ? Math.floor(t * 9) % 8 : idle, 200 + 600 * p, 540, 5 - 1.5 * p, 1);
      if (t > 3) {
        this.rect(`rgba(255,255,255,${Math.min(0.95, (t - 3) / 1.5)})`, 0, 0, 1600, 573);
      }
      if (t >= 4.6) {
        this.finish();
        return;
      }
    }

    this.rect('#000', 0, 0, 1600, 34);
    this.rect('#000', 0, 470, 1600, 103);
    x.font = 'italic 34px Georgia';
    x.textAlign = 'center';
    x.fillStyle = '#e8dcc0';
    const typed = TEXT_LINES[this.slideIndex].slice(0, Math.floor(t * 32));
    this.wrap(typed).forEach((line, idx) => {
      x.fillText(line, 800, 525 + idx * 38);
    });
    if (t < 0.6) {
      this.rect(`rgba(0,0,0,${1 - t / 0.6})`, 0, 0, 1600, 573);
    }
  }
}
