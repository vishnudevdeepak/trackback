// 5x4 Circuit Wire Maze for the Fuse Box ("Fix the fuse")
// Bitmask directions: N = 1, E = 2, S = 4, W = 8, 0 = Burned/Blocked breaker

const N = 1;
const E = 2;
const S = 4;
const W = 8;

const ROWS = 4;
const COLS = 5;

function rotateCW(mask: number, steps = 1): number {
  let m = mask;
  for (let i = 0; i < steps; i++) {
    m =
      ((m & N) ? E : 0) |
      ((m & E) ? S : 0) |
      ((m & S) ? W : 0) |
      ((m & W) ? N : 0);
  }
  return m;
}

const INITIAL_BOARD: number[] = [
  // row 0
  E | S, rotateCW(E | S, 2), rotateCW(W | E, 1), rotateCW(W | S, 3), N | W,
  // row 1 (IN enters left at row 1, col 0)
  rotateCW(W | S, 3), rotateCW(N | S, 1), 0, N | S, N | E,
  // row 2 (OUT exits right at row 2, col 4)
  N | E, rotateCW(N | W, 2), 0, rotateCW(N | E, 3), rotateCW(W | E, 1),
  // row 3
  N | E, W | E, 0, W | S, N | W,
];

export class FuseMazeController {
  private cells: number[] = [...INITIAL_BOARD];
  private powered: boolean[] = Array(ROWS * COLS).fill(false);
  private solved = false;
  private onSolved: () => void;
  private onTileTurn?: () => void;

  constructor(onSolved: () => void, onTileTurn?: () => void) {
    this.onSolved = onSolved;
    this.onTileTurn = onTileTurn;
    this.recomputePower();
  }

  public reset(): void {
    this.cells = [...INITIAL_BOARD];
    this.solved = false;
    this.recomputePower();
  }

  public isSolved(): boolean {
    return this.solved;
  }

  private recomputePower(): void {
    this.powered.fill(false);
    const startIdx = 1 * COLS + 0; // (row 1, col 0) expects W input
    const endIdx = 2 * COLS + (COLS - 1); // (row 2, col 4) expects E output

    if ((this.cells[startIdx] & W) !== 0) {
      const queue: number[] = [startIdx];
      this.powered[startIdx] = true;

      while (queue.length > 0) {
        const idx = queue.shift()!;
        const r = Math.floor(idx / COLS);
        const c = idx % COLS;
        const mask = this.cells[idx];

        const neighbors: Array<[number, number, number, number]> = [
          [r - 1, c, N, S],
          [r, c + 1, E, W],
          [r + 1, c, S, N],
          [r, c - 1, W, E],
        ];

        for (const [nr, nc, outBit, inBit] of neighbors) {
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
          if ((mask & outBit) === 0) continue;
          const nIdx = nr * COLS + nc;
          if (this.powered[nIdx]) continue;
          if ((this.cells[nIdx] & inBit) === 0) continue;
          this.powered[nIdx] = true;
          queue.push(nIdx);
        }
      }
    }

    const nowSolved = this.powered[endIdx] && (this.cells[endIdx] & E) !== 0;
    if (nowSolved && !this.solved) {
      this.solved = true;
      this.onSolved();
    }
  }

  public rotateTile(idx: number): void {
    if (this.solved || this.cells[idx] === 0) return;
    this.cells[idx] = rotateCW(this.cells[idx], 1);
    this.onTileTurn?.();
    this.recomputePower();
  }

  public mount(container: HTMLElement): void {
    container.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'maze-wrapper';

    const inBadge = document.createElement('div');
    inBadge.className = 'maze-io maze-in';
    inBadge.innerHTML = '<span>IN ⚡</span><span class="maze-io-arrow">→</span>';
    wrapper.appendChild(inBadge);

    const grid = document.createElement('div');
    grid.className = 'maze-grid';

    for (let i = 0; i < ROWS * COLS; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const mask = this.cells[i];
      const isBurned = mask === 0;
      const isPowered = this.powered[i];
      btn.className = `maze-tile${isBurned ? ' burned' : ''}${isPowered ? ' powered' : ''}`;
      btn.dataset.idx = String(i);
      btn.setAttribute(
        'aria-label',
        isBurned ? 'Burned fuse breaker' : `Circuit tile ${i + 1}, click to rotate`
      );
      btn.innerHTML = this.renderTileSvg(mask, isPowered);
      if (!isBurned && !this.solved) {
        btn.addEventListener('click', () => {
          this.rotateTile(i);
          this.mount(container);
        });
      }
      grid.appendChild(btn);
    }

    wrapper.appendChild(grid);

    const outBadge = document.createElement('div');
    outBadge.className = `maze-io maze-out${this.solved ? ' lit' : ''}`;
    outBadge.innerHTML = '<span class="maze-io-arrow">→</span><span>LAMP #04</span>';
    wrapper.appendChild(outBadge);

    container.appendChild(wrapper);
  }

  private renderTileSvg(mask: number, isPowered: boolean): string {
    if (mask === 0) {
      return `
        <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
          <rect x="6" y="6" width="28" height="28" rx="4" fill="#171215" stroke="#5c282b" stroke-width="1.5" />
          <path d="M 13 13 L 27 27 M 27 13 L 13 27" stroke="#b9444a" stroke-width="2.5" stroke-linecap="round" />
        </svg>`;
    }

    const stroke = isPowered ? '#7fe6ff' : '#58697c';
    const glow = isPowered ? '#d8f7ff' : '#94a7bd';
    const segs: string[] = [];
    if (mask & N) segs.push('<line x1="20" y1="20" x2="20" y2="0" />');
    if (mask & E) segs.push('<line x1="20" y1="20" x2="40" y2="20" />');
    if (mask & S) segs.push('<line x1="20" y1="20" x2="20" y2="40" />');
    if (mask & W) segs.push('<line x1="20" y1="20" x2="0" y2="20" />');

    return `
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <g stroke="${stroke}" stroke-width="6" stroke-linecap="round">
          ${segs.join('')}
        </g>
        <g stroke="${glow}" stroke-width="2" stroke-linecap="round">
          ${segs.join('')}
        </g>
        <circle cx="20" cy="20" r="3.2" fill="${glow}" />
      </svg>`;
  }
}
