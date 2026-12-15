import './style.css';
import { AlleyScene } from './game/AlleyScene';
import { AudioEngine } from './game/AudioEngine';
import { FuseMazeController } from './game/fuseMaze';
import { pixelTear } from './game/pixelTear';
import { ProloguePlayer } from './game/prologue';
import {
  DetectiveAction,
  ENTRY_X,
  FUSE_X,
  GameMode,
  InteractionPromptInfo,
  LAMP_X,
  T_DOOR_SLAM,
  T_FUSE_SPARK,
  T_LAMP_BLOW,
  T_LAMP_FLICKER_START,
  T_SHOT,
  WORLD_MAX_X,
  WORLD_MIN_X,
  clamp,
  evaluateTimeline,
  findNearestPrompt,
  lerp,
  positionToTime,
} from './game/timeline';

// DOM References
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const camLabel = document.getElementById('cam-label') as HTMLSpanElement;
const recDot = document.querySelector('.rec-dot') as HTMLSpanElement;
const tapeTransport = document.getElementById('tape-transport') as HTMLSpanElement;
const tapeTimestamp = document.getElementById('tape-timestamp') as HTMLSpanElement;
const rewindBanner = document.getElementById('rewind-banner') as HTMLDivElement;
const rewindTimestamp = document.getElementById('rewind-timestamp') as HTMLSpanElement;
const promptBtn = document.getElementById('interaction-prompt') as HTMLButtonElement;
const promptLabel = document.getElementById('interaction-label') as HTMLSpanElement;
const inspectModal = document.getElementById('inspect-modal') as HTMLDivElement;
const inspectTitle = document.getElementById('inspect-title') as HTMLSpanElement;
const inspectDiagram = document.getElementById('inspect-diagram') as HTMLDivElement;
const inspectCaption = document.getElementById('inspect-caption') as HTMLParagraphElement;
const inspectClose = document.getElementById('inspect-close') as HTMLButtonElement;
const corruptOverlay = document.getElementById('corrupt-overlay') as HTMLDivElement;
const corruptFlashFrame = document.getElementById('corrupt-flash-frame') as HTMLDivElement;
const corruptMessage = document.getElementById('corrupt-message') as HTMLDivElement;
const replayCue = document.getElementById('replay-cue') as HTMLDivElement;
const endingOverlay = document.getElementById('ending-overlay') as HTMLDivElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const audioUnlockChip = document.getElementById('audio-unlock-chip') as HTMLButtonElement;
const prologueOverlay = document.getElementById('prologue-overlay') as HTMLDivElement;
const prologueCanvas = document.getElementById('prologue-canvas') as HTMLCanvasElement;

const scene = new AlleyScene(canvas);
const audio = new AudioEngine();

function formatTimestamp(t: number): string {
  const baseSec = 4 + t;
  const whole = Math.floor(baseSec);
  const hundredths = Math.floor((baseSec - whole) * 100);
  return `23:14:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function openInspectionModal(kind: 'fuse_box' | 'street_lamp'): void {
  if (kind === 'fuse_box') {
    inspectTitle.textContent = 'THEATRE ALLEY // FUSE BOX MAZE';
    fuseMaze.mount(inspectDiagram);
    inspectCaption.innerHTML = fuseFixed
      ? '<strong>Circuit repaired!</strong> Now walk <strong>left (◄◄ Rewind)</strong> past the blackout so Streetlight #04 stays lit.'
      : 'Click circuit tiles to route current from <strong>IN ⚡</strong> to <strong>LAMP #04</strong> around the burned breakers.';
  } else {
    inspectTitle.textContent = 'STREETLIGHT #04 // POWER FEED';
    inspectDiagram.innerHTML = `
      <svg viewBox="0 0 280 150" width="280" height="150" aria-hidden="true">
        <rect width="280" height="150" fill="#0b0e13" />
        <polygon points="85,18 195,18 220,44 60,44" fill="#1e242d" stroke="#485360" stroke-width="2" />
        <rect x="122" y="44" width="36" height="22" rx="2" fill="#7c6334" />
        <path d="M 124 66 C 102 74, 102 122, 140 128 C 178 122, 178 74, 156 66 Z" fill="#191e26" stroke="#8092a6" stroke-width="2" />
        <path d="M 130 68 L 134 94 L 140 86 L 146 95 L 150 68" stroke="#7fb9e8" stroke-width="2" fill="none" />
        <text x="140" y="143" fill="#899bad" font-size="9" text-anchor="middle" font-family="monospace">FEED FROM THEATRE FUSE BOX</text>
      </svg>`;
    inspectCaption.innerHTML =
      'The bulb is intact—power dropped when the <strong>fuse box beside the theatre door</strong> shorted out. Repair the fuse maze, then rewind left past the outage.';
  }
  inspectModal.classList.remove('hidden');
}

// Game State
let mode: GameMode = 'PROLOGUE';
let timelineT = 2.4;
let prevTimelineT = 2.4;
let playerX = ENTRY_X;
let playerFacing = 1;
let playerWalkCycle = 0;
let playerStride = 0;
let fuseFixed = false;
let lampRestored = false;
let firstRunMode = true;
let shootSoundPlayed = false;
let corruptTearPlayed = false;
let punchLunge = 0;
let detectiveAction: DetectiveAction = 'none';
let detectiveActionTimer = 0;
let activeInspectTarget: 'fuse_box' | 'street_lamp' | null = null;

const fuseMaze = new FuseMazeController(
  () => {
    fuseFixed = true;
    audio.playBulbSwap();
    inspectCaption.innerHTML =
      '<strong>Circuit repaired!</strong> Now walk <strong>left (◄◄ Rewind)</strong> past the blackout (23:14:13.60) so Streetlight #04 never goes out.';
  },
  () => {
    unlockAudio();
    audio.playDoorLatch();
  }
);

let cameraModeBlend = 0;
let cctvMix = 1;
let rewindMix = 0;
let corruptAmount = 0;
let rainScale = 1;

let stateTimer = 0;
let entrySwapped = false;
let failReplayedThisVisit = false;
let activePrompt: InteractionPromptInfo | null = null;

const keys = {
  left: false,
  right: false,
  shift: false,
};

function unlockAudio(): void {
  if (!audio.isUnlocked()) {
    audio.unlock();
    audioUnlockChip.classList.add('hidden');
  }
}

function resetPlayAtLeftExtreme(isFirstRun = false): void {
  firstRunMode = isFirstRun;
  shootSoundPlayed = false;
  corruptTearPlayed = false;
  fuseFixed = false;
  lampRestored = false;
  fuseMaze.reset();
  playerX = ENTRY_X;
  playerFacing = 1;
  playerWalkCycle = 0;
  playerStride = 0;
  punchLunge = 0;
  detectiveAction = 'none';
  detectiveActionTimer = 0;
  activeInspectTarget = null;
  timelineT = positionToTime(ENTRY_X);
  prevTimelineT = timelineT;
  cameraModeBlend = 1;
  cctvMix = 0;
  rewindMix = 0;
  corruptAmount = 0;
  rainScale = 0;
  failReplayedThisVisit = false;
  inspectModal.classList.add('hidden');
  replayCue.classList.add('hidden');
  corruptOverlay.classList.add('hidden');
  corruptFlashFrame.classList.add('hidden');
  corruptMessage.classList.add('hidden');
  recDot.classList.remove('restored');
  camLabel.textContent = 'CAM-04 // THEATRE ALLEY';
}

function triggerInteraction(): void {
  if (mode !== 'PLAY' || !activePrompt) return;
  unlockAudio();

  if (activePrompt.id === 'fuse_box' || activePrompt.id === 'street_lamp') {
    if (!inspectModal.classList.contains('hidden')) {
      inspectModal.classList.add('hidden');
      activeInspectTarget = null;
    } else {
      activeInspectTarget = activePrompt.id;
      openInspectionModal(activePrompt.id);
    }
  } else if (firstRunMode && activePrompt.id === 'murderer') {
    inspectModal.classList.add('hidden');
    activeInspectTarget = null;
    promptBtn.classList.add('hidden');
    activePrompt = null;
    mode = 'CORRUPT';
    stateTimer = 0;
    punchLunge = 0;
    shootSoundPlayed = false;
    corruptTearPlayed = false;
    playerFacing = 1;
    detectiveAction = 'shoot';
    detectiveActionTimer = 0;
  }
}

function enterIntroFromPrologue(): void {
  prologue.stop();
  prologueOverlay.classList.add('hidden');
  resetToIntro();
}

const prologue = new ProloguePlayer(prologueCanvas, enterIntroFromPrologue);
prologue.start();

function resetToIntro(): void {
  prologue.stop();
  prologueOverlay.classList.add('hidden');
  resetPlayAtLeftExtreme(true);
  timelineT = 2.4;
  prevTimelineT = 2.4;
  cameraModeBlend = 0;
  cctvMix = 1;
  rainScale = 1;
  stateTimer = 0;
  entrySwapped = false;
  mode = 'INTRO';

  endingOverlay.classList.add('hidden');
  promptBtn.classList.add('hidden');
}

// Event Listeners
window.addEventListener('resize', () => scene.resize());

prologueCanvas.addEventListener('click', () => {
  unlockAudio();
  if (mode === 'PROLOGUE') prologue.next();
});

window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (mode === 'PROLOGUE') {
    if ((e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'Enter') && !e.repeat) {
      e.preventDefault();
      prologue.next();
    } else if (e.code === 'ArrowLeft' && !e.repeat) {
      prologue.prev();
    } else if (e.code === 'KeyR' && !e.repeat) {
      prologue.restart();
    } else if (e.code === 'Escape' && !e.repeat) {
      prologue.finish();
    }
    return;
  }
  if (mode === 'CORRUPT') {
    if (e.code === 'Space' && !e.repeat && !corruptMessage.classList.contains('hidden')) {
      e.preventDefault();
      corruptAmount = 0;
      keys.left = false;
      keys.right = false;
      keys.shift = false;
      resetPlayAtLeftExtreme(false);
      mode = 'PLAY';
    }
    return;
  }
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.shift = true;

  if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
    if (
      !inspectModal.classList.contains('hidden') &&
      activePrompt?.id !== 'fuse_box' &&
      activePrompt?.id !== 'street_lamp'
    ) {
      inspectModal.classList.add('hidden');
      activeInspectTarget = null;
      return;
    }
    triggerInteraction();
  }

  if (e.code === 'Escape' && !inspectModal.classList.contains('hidden')) {
    inspectModal.classList.add('hidden');
    activeInspectTarget = null;
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.shift = false;
});

promptBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  triggerInteraction();
});

inspectClose.addEventListener('click', () => {
  inspectModal.classList.add('hidden');
  activeInspectTarget = null;
});

inspectModal.addEventListener('click', (e) => {
  if (e.target === inspectModal) {
    inspectModal.classList.add('hidden');
    activeInspectTarget = null;
  }
});

replayBtn.addEventListener('click', () => {
  unlockAudio();
  resetToIntro();
});

audioUnlockChip.addEventListener('click', unlockAudio);
window.addEventListener('pointerdown', unlockAudio, { once: true });

// Audio Edge Trigger Helper
function checkCrossed(prev: number, curr: number, target: number): 'forward' | 'backward' | null {
  if (prev < target && curr >= target) return 'forward';
  if (prev > target && curr <= target) return 'backward';
  return null;
}

function triggerTimelineAudio(prev: number, curr: number, solved: boolean): void {
  if (prev === curr || solved) return;

  const slamCross = checkCrossed(prev, curr, T_DOOR_SLAM);
  if (slamCross) audio.playTimelineSound('doorSlam', slamCross === 'backward', 0.85);

  const sparkCross = checkCrossed(prev, curr, T_FUSE_SPARK);
  if (sparkCross) audio.playTimelineSound('fuseSpark', sparkCross === 'backward', 0.78);

  if (prev < T_LAMP_FLICKER_START && curr >= T_LAMP_FLICKER_START) {
    audio.playTimelineSound('lampFlicker', false, 0.72);
  } else if (prev > T_LAMP_BLOW && curr <= T_LAMP_BLOW) {
    audio.playTimelineSound('lampFlicker', true, 0.72);
  }

  const shotCross = checkCrossed(prev, curr, T_SHOT);
  if (shotCross) audio.playTimelineSound('gunshot', shotCross === 'backward', 0.9);
}

// Main Loop
let lastTime = performance.now();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  prevTimelineT = timelineT;
  let showDetective = true;
  let isRewinding = false;
  let isPaused = false;

  if (mode === 'PROLOGUE') {
    prologue.update();
    audio.setTransportState(false, true);
    return;
  }

  if (mode === 'INTRO') {
    showDetective = false;
    timelineT += dt * 0.92;
    cameraModeBlend = 0;
    cctvMix = 1;
    rewindMix = 0;
    corruptAmount = 0;
    tapeTransport.textContent = '▶ CCTV';
    audio.setTransportState(false, false);
    triggerTimelineAudio(prevTimelineT, timelineT, false);

    if (timelineT >= 13.5) {
      timelineT = 13.5;
      mode = 'ENTRY_TRANSITION';
      stateTimer = 0;
      entrySwapped = false;
      void pixelTear.play({ duration: 0.75, hold: 0.14, out: 0.4 });
    }
  } else if (mode === 'ENTRY_TRANSITION') {
    stateTimer += dt;
    tapeTransport.textContent = '❚❚ RESET';
    audio.setTransportState(false, true);

    if (!entrySwapped && stateTimer >= 0.48) {
      entrySwapped = true;
      resetPlayAtLeftExtreme(true);
    }
    showDetective = entrySwapped;

    if (stateTimer >= 1.05) {
      mode = 'PLAY';
      cameraModeBlend = 1;
      cctvMix = 0;
    }
  } else if (mode === 'PLAY') {
    const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const walkSpeed = keys.shift ? 2.6 : 1.45;

    if (moveDir !== 0 && inspectModal.classList.contains('hidden')) {
      const maxX = firstRunMode ? 10.9 : WORLD_MAX_X - 0.5;
      playerX = clamp(playerX + moveDir * walkSpeed * dt, WORLD_MIN_X + 0.5, maxX);
      playerFacing = moveDir;
      playerWalkCycle += moveDir * dt * (keys.shift ? 7.2 : 5.4);
      playerStride = lerp(playerStride, keys.shift ? 2.0 : 1.0, dt * 14);
      timelineT = positionToTime(playerX);
      isRewinding = moveDir < 0;
    } else {
      isPaused = true;
      playerStride = lerp(playerStride, 0, dt * 12);
    }

    // Rewinding past T_LAMP_BLOW after solving the fuse maze restores the lamp!
    if (fuseFixed && timelineT <= T_LAMP_BLOW) {
      lampRestored = true;
    }

    if (!inspectModal.classList.contains('hidden')) {
      detectiveAction = 'crouch_inspect';
      const anchorX = activeInspectTarget === 'fuse_box' ? FUSE_X : LAMP_X;
      if (Math.abs(playerX - anchorX) > 2.3) {
        inspectModal.classList.add('hidden');
        activeInspectTarget = null;
        detectiveAction = 'none';
      }
    } else if (detectiveAction === 'crouch_inspect') {
      detectiveAction = 'none';
    }

    const rewindStep = dt / 0.2;
    rewindMix = isRewinding
      ? Math.min(1, rewindMix + rewindStep)
      : Math.max(0, rewindMix - rewindStep);

    audio.setTransportState(isRewinding, isPaused);
    triggerTimelineAudio(prevTimelineT, timelineT, lampRestored);

    if (isRewinding) {
      tapeTransport.textContent = '◄◄ REWIND';
      rewindBanner.classList.add('visible');
    } else if (isPaused) {
      tapeTransport.textContent = '❚❚ PAUSED';
      rewindBanner.classList.remove('visible');
    } else {
      tapeTransport.textContent = '▶ PLAY';
      rewindBanner.classList.remove('visible');
    }

    if (playerX >= 26.4) {
      if (lampRestored) {
        mode = 'ENDING_TRANSITION';
        stateTimer = 0;
        activePrompt = null;
        promptBtn.classList.add('hidden');
        replayCue.classList.add('hidden');
        rewindBanner.classList.remove('visible');
      } else if (!failReplayedThisVisit) {
        failReplayedThisVisit = true;
        mode = 'REPLAY_FAIL';
        stateTimer = 0;
        timelineT = 11.1;
        prevTimelineT = 11.1;
        const cueSpan = replayCue.querySelector('span');
        if (cueSpan) {
          cueSpan.textContent = fuseFixed
            ? 'FUSE FIXED TOO LATE — MOVE LEFT TO REWIND BEFORE BLACKOUT'
            : 'TAPE END // LAMP WENT OUT — MOVE LEFT TO REWIND';
        }
        replayCue.classList.remove('hidden');
      }
    } else {
      if (playerX < 25.0) {
        failReplayedThisVisit = false;
      }
      if (playerX < 26.0) {
        replayCue.classList.add('hidden');
      }
    }
  } else if (mode === 'REPLAY_FAIL') {
    if (keys.left) {
      mode = 'PLAY';
      playerX = 26.2;
      timelineT = positionToTime(playerX);
      prevTimelineT = timelineT;
    } else {
      timelineT = Math.min(positionToTime(playerX), timelineT + dt * 1.45);
      triggerTimelineAudio(prevTimelineT, timelineT, false);
      tapeTransport.textContent = '▶ REPLAY';
      if (timelineT >= positionToTime(playerX) - 0.02) {
        mode = 'PLAY';
      }
    }
  } else if (mode === 'CORRUPT') {
    stateTimer += dt;
    detectiveAction = 'shoot';
    detectiveActionTimer = stateTimer;
    rewindMix = 0;
    promptBtn.classList.add('hidden');
    rewindBanner.classList.remove('visible');
    audio.setTransportState(false, true);

    if (!shootSoundPlayed && stateTimer >= 0.26) {
      shootSoundPlayed = true;
      audio.playTimelineSound('gunshot', false, 0.9);
    }

    if (stateTimer < 1.55) {
      corruptAmount = 0;
      tapeTransport.textContent = '▶ PLAY';
      corruptOverlay.classList.add('hidden');
      corruptFlashFrame.classList.add('hidden');
      corruptMessage.classList.add('hidden');
    } else {
      if (!corruptTearPlayed) {
        corruptTearPlayed = true;
        audio.playTapeCorrupted();
        const tearTarget = evaluateTimeline(timelineT, fuseFixed, lampRestored);
        void pixelTear.play({
          duration: 0.85,
          hold: 0.24,
          out: 0.45,
          x: (tearTarget.murderer.x / WORLD_MAX_X) * window.innerWidth,
        });
      }
      tapeTransport.textContent = '!! ERROR';
      corruptOverlay.classList.remove('hidden');

      if (stateTimer < 1.8) {
        corruptAmount = lerp(0.25, 0.95, (stateTimer - 1.55) / 0.25);
        corruptFlashFrame.classList.add('hidden');
        corruptMessage.classList.add('hidden');
      } else if (stateTimer < 2.0) {
        corruptAmount = 0.2;
        corruptFlashFrame.classList.remove('hidden');
        corruptMessage.classList.add('hidden');
      } else {
        corruptAmount = 0.72;
        corruptFlashFrame.classList.add('hidden');
        corruptMessage.classList.remove('hidden');
      }
    }
  } else if (mode === 'ENDING_TRANSITION') {
    stateTimer += dt;
    const alpha = clamp(stateTimer / 1.0, 0, 1);
    const smooth = alpha * alpha * (3 - 2 * alpha);
    cameraModeBlend = 1 - smooth;
    cctvMix = smooth;
    rewindMix = 0;
    showDetective = false;
    recDot.classList.add('restored');
    camLabel.textContent = 'CAM-04 // TAPE RESTORED';
    tapeTransport.textContent = '▶ CCTV';

    if (alpha >= 1) {
      mode = 'ENDING';
      timelineT = 3.8;
      prevTimelineT = 3.8;
      stateTimer = 0;
    }
  } else if (mode === 'ENDING') {
    showDetective = false;
    cameraModeBlend = 0;
    cctvMix = 1;
    timelineT += dt * 1.15;
    tapeTransport.textContent = '▶ RESTORED';
    audio.setTransportState(false, false);

    if (timelineT >= 13.7) {
      timelineT = 13.7;
      mode = 'ENDING_CARD';
      endingOverlay.classList.remove('hidden');
    }
  } else if (mode === 'ENDING_CARD') {
    showDetective = false;
    cameraModeBlend = 0;
    cctvMix = 1;
    tapeTransport.textContent = '❚❚ END';
  }

  const snapshot = evaluateTimeline(timelineT, fuseFixed, lampRestored);

  const rawDeltaT = timelineT - prevTimelineT;
  const targetRainScale =
    Math.abs(rawDeltaT) > 0.45 ? 0 : clamp(rawDeltaT / Math.max(dt * 1.35, 0.001), -1.6, 1.6);
  rainScale = lerp(rainScale, targetRainScale, Math.min(1, dt * 14));

  scene.updateRain(timelineT, rainScale);
  scene.applySnapshot(
    snapshot,
    playerX,
    playerWalkCycle,
    playerStride,
    playerFacing,
    showDetective,
    punchLunge,
    now / 1000,
    detectiveAction,
    detectiveActionTimer
  );

  const shotShake =
    !snapshot.lampRestored && timelineT >= T_SHOT && timelineT <= T_SHOT + 0.25
      ? 1 - (timelineT - T_SHOT) / 0.25
      : 0;
  const totalShake = Math.max(snapshot.doorShake * 0.65, shotShake * 1.1);
  scene.updateCamera(cameraModeBlend, playerX, totalShake, now / 1000);

  const ts = formatTimestamp(timelineT);
  tapeTimestamp.textContent = ts;
  rewindTimestamp.textContent = ts;

  if (mode === 'PLAY' && inspectModal.classList.contains('hidden')) {
    activePrompt = findNearestPrompt(playerX, snapshot, firstRunMode);
    if (activePrompt) {
      const screenPos = scene.projectToScreen(
        activePrompt.worldX,
        activePrompt.worldY,
        activePrompt.worldZ
      );
      const px = clamp(screenPos.x, 90, window.innerWidth - 90);
      const py = clamp(screenPos.y, 85, window.innerHeight - 40);
      promptBtn.style.left = `${px}px`;
      promptBtn.style.top = `${py}px`;
      promptLabel.textContent = activePrompt.label;
      promptBtn.classList.toggle('danger', activePrompt.danger);
      promptBtn.classList.remove('hidden');
    } else {
      promptBtn.classList.add('hidden');
    }
  } else {
    activePrompt = null;
    promptBtn.classList.add('hidden');
  }

  scene.render(now / 1000, rewindMix, cctvMix, corruptAmount);
}

requestAnimationFrame(frame);
