import './style.css';
import { AlleyScene } from './game/AlleyScene';
import { AudioEngine } from './game/AudioEngine';
import {
  ENTRY_X,
  GameMode,
  InteractionPromptInfo,
  LAMP_X,
  T_DOOR_SLAM,
  T_LAMP_BLOW,
  T_LAMP_FLICKER_START,
  T_MAX,
  T_MIN,
  T_SHOT,
  WORLD_MAX_X,
  WORLD_MIN_X,
  clamp,
  evaluateTimeline,
  findNearestPrompt,
  lerp,
} from './game/timeline';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const camLabel = document.getElementById('cam-label') as HTMLElement;
const recDot = document.querySelector('.rec-dot') as HTMLElement;
const tapeTransport = document.getElementById('tape-transport') as HTMLElement;
const tapeTimestamp = document.getElementById('tape-timestamp') as HTMLElement;
const rewindBanner = document.getElementById('rewind-banner') as HTMLElement;
const rewindTimestamp = document.getElementById('rewind-timestamp') as HTMLElement;
const promptBtn = document.getElementById('interaction-prompt') as HTMLButtonElement;
const promptLabel = document.getElementById('interaction-label') as HTMLElement;

const bulbModal = document.getElementById('bulb-inspect-modal') as HTMLElement;
const inspectCloseBtn = document.getElementById('inspect-close') as HTMLButtonElement;

const corruptOverlay = document.getElementById('corrupt-overlay') as HTMLElement;
const corruptFlashFrame = document.getElementById('corrupt-flash-frame') as HTMLElement;
const corruptMessage = document.getElementById('corrupt-message') as HTMLElement;

const replayCue = document.getElementById('replay-cue') as HTMLElement;
const endingOverlay = document.getElementById('ending-overlay') as HTMLElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const audioUnlockChip = document.getElementById('audio-unlock-chip') as HTMLButtonElement;

const scene = new AlleyScene(canvas);
const audio = new AudioEngine();

function formatTimestamp(t: number): string {
  const baseSec = 4 + t;
  const whole = Math.floor(baseSec);
  const hundredths = Math.floor((baseSec - whole) * 100);
  return `23:14:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

// Game State
let mode: GameMode = 'INTRO';
let timelineT = 4.4;
let prevTimelineT = 4.4;
let playerX = ENTRY_X;
let playerFacing = -1;
let playerWalkCycle = 0;
let playerStride = 0;
let doorProppedOpen = false;
let hasSpareBulb = false;
let bulbReplaced = false;
let punchLunge = 0;

let cameraModeBlend = 0;
let cctvMix = 1;
let rewindMix = 0;
let corruptAmount = 0;

let stateTimer = 0;
let failReplayedThisVisit = false;
let activePrompt: InteractionPromptInfo | null = null;

const keys = {
  left: false,
  right: false,
};

function unlockAudio(): void {
  if (!audio.isUnlocked()) {
    audio.unlock();
    audioUnlockChip.classList.add('hidden');
  }
}

function triggerInteraction(): void {
  if (mode !== 'PLAY' || !activePrompt) return;
  unlockAudio();

  if (activePrompt.id === 'arch_bulb') {
    hasSpareBulb = true;
    audio.playBulbSwap();
  } else if (activePrompt.id === 'door') {
    doorProppedOpen = !doorProppedOpen;
    audio.playDoorLatch();
  } else if (activePrompt.id === 'street_lamp') {
    if (hasSpareBulb) {
      hasSpareBulb = false;
      bulbReplaced = true;
      failReplayedThisVisit = false;
      bulbModal.classList.add('hidden');
      audio.playBulbSwap();
    } else {
      bulbModal.classList.toggle('hidden');
    }
  } else if (activePrompt.id === 'murderer') {
    bulbModal.classList.add('hidden');
    mode = 'CORRUPT';
    stateTimer = 0;
    punchLunge = 1;
    audio.playTapeCorrupted();
  }
}

function resetToIntro(): void {
  doorProppedOpen = false;
  hasSpareBulb = false;
  bulbReplaced = false;
  playerX = ENTRY_X;
  playerFacing = -1;
  playerWalkCycle = 0;
  playerStride = 0;
  punchLunge = 0;
  timelineT = 4.4;
  prevTimelineT = 4.4;
  cameraModeBlend = 0;
  cctvMix = 1;
  rewindMix = 0;
  corruptAmount = 0;
  stateTimer = 0;
  failReplayedThisVisit = false;
  mode = 'INTRO';

  bulbModal.classList.add('hidden');
  corruptOverlay.classList.add('hidden');
  corruptFlashFrame.classList.add('hidden');
  corruptMessage.classList.add('hidden');
  replayCue.classList.add('hidden');
  endingOverlay.classList.add('hidden');
  promptBtn.classList.add('hidden');
  recDot.classList.remove('restored');
  camLabel.textContent = 'CAM-04 // THEATRE ALLEY';
}

// Event Listeners
window.addEventListener('resize', () => scene.resize());

window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;

  if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
    if (!bulbModal.classList.contains('hidden') && activePrompt?.id !== 'street_lamp') {
      bulbModal.classList.add('hidden');
      return;
    }
    triggerInteraction();
  }

  if (e.code === 'Escape') {
    bulbModal.classList.add('hidden');
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
});

window.addEventListener('pointerdown', unlockAudio, { once: true });
audioUnlockChip.addEventListener('click', unlockAudio);
promptBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  triggerInteraction();
});
inspectCloseBtn.addEventListener('click', () => bulbModal.classList.add('hidden'));
replayBtn.addEventListener('click', () => {
  unlockAudio();
  resetToIntro();
});

function checkCrossed(prev: number, curr: number, target: number): 'forward' | 'backward' | null {
  if (prev < target && curr >= target) return 'forward';
  if (prev > target && curr <= target) return 'backward';
  return null;
}

function triggerTimelineAudio(
  prev: number,
  curr: number,
  propped: boolean,
  replaced: boolean
): void {
  if (prev === curr) return;

  if (!propped) {
    const slamCross = checkCrossed(prev, curr, T_DOOR_SLAM);
    if (slamCross) audio.playTimelineSound('doorSlam', slamCross === 'backward', 0.85);
  }

  if (!replaced) {
    if (prev < T_LAMP_FLICKER_START && curr >= T_LAMP_FLICKER_START) {
      audio.playTimelineSound('lampFlicker', false, 0.72);
    } else if (prev > T_LAMP_BLOW && curr <= T_LAMP_BLOW) {
      audio.playTimelineSound('lampFlicker', true, 0.72);
    }

    const shotCross = checkCrossed(prev, curr, T_SHOT);
    if (shotCross) audio.playTimelineSound('gunshot', shotCross === 'backward', 0.9);
  }
}

// Main Loop
let lastTime = performance.now();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  prevTimelineT = timelineT;
  let rainScale = 1;
  let showDetective = true;
  let isRewinding = false;
  let isPaused = false;

  if (mode === 'INTRO') {
    showDetective = false;
    timelineT += dt * 1.15;
    cameraModeBlend = 0;
    cctvMix = 1;
    rewindMix = 0;
    corruptAmount = 0;
    tapeTransport.textContent = '▶ CCTV';
    audio.setTransportState(false, false);
    triggerTimelineAudio(prevTimelineT, timelineT, false, false);

    if (timelineT >= 13.0) {
      timelineT = 13.0;
      mode = 'ENTRY_TRANSITION';
      stateTimer = 0;
      playerX = ENTRY_X;
      playerFacing = -1;
    }
  } else if (mode === 'ENTRY_TRANSITION') {
    stateTimer += dt;
    const alpha = clamp(stateTimer / 1.15, 0, 1);
    const smooth = alpha * alpha * (3 - 2 * alpha);
    cameraModeBlend = smooth;
    cctvMix = 1 - smooth;
    timelineT = 13.0;
    tapeTransport.textContent = '❚❚ PAUSED';
    audio.setTransportState(false, true);

    if (alpha >= 1) {
      mode = 'PLAY';
      cameraModeBlend = 1;
      cctvMix = 0;
    }
  } else if (mode === 'PLAY') {
    const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const walkSpeed = 5.1;

    if (moveDir !== 0 && bulbModal.classList.contains('hidden')) {
      const prevPlayerX = playerX;
      playerX = clamp(playerX + moveDir * walkSpeed * dt, WORLD_MIN_X + 0.5, WORLD_MAX_X - 0.5);
      const actualDx = playerX - prevPlayerX;
      playerFacing = moveDir;
      playerWalkCycle += dt * 9.5;
      playerStride = lerp(playerStride, 1, dt * 14);
      timelineT = clamp(timelineT + actualDx * 0.5, T_MIN, T_MAX);
      isRewinding = moveDir < 0;
      rainScale = isRewinding ? -1.15 : 1;
    } else {
      isPaused = true;
      playerStride = lerp(playerStride, 0, dt * 12);
      rainScale = 0.12;
    }

    if (!bulbModal.classList.contains('hidden') && Math.abs(playerX - LAMP_X) > 2.3) {
      bulbModal.classList.add('hidden');
    }

    const rewindStep = dt / 0.2;
    rewindMix = isRewinding
      ? Math.min(1, rewindMix + rewindStep)
      : Math.max(0, rewindMix - rewindStep);

    audio.setTransportState(isRewinding, isPaused);
    triggerTimelineAudio(prevTimelineT, timelineT, doorProppedOpen, bulbReplaced);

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

    if (bulbReplaced && timelineT >= 13.2 && moveDir > 0) {
      mode = 'ENDING_TRANSITION';
      stateTimer = 0;
      activePrompt = null;
      promptBtn.classList.add('hidden');
      replayCue.classList.add('hidden');
      rewindBanner.classList.remove('visible');
    } else if (!bulbReplaced && playerX >= WORLD_MAX_X - 1.4) {
      if (!failReplayedThisVisit) {
        failReplayedThisVisit = true;
        mode = 'REPLAY_FAIL';
        stateTimer = 0;
        timelineT = 11.7;
        prevTimelineT = 11.7;
        replayCue.classList.remove('hidden');
      }
    } else {
      if (playerX < WORLD_MAX_X - 2.6) {
        failReplayedThisVisit = false;
      }
      if (playerX < WORLD_MAX_X - 1.8) {
        replayCue.classList.add('hidden');
      }
    }
  } else if (mode === 'REPLAY_FAIL') {
    if (keys.left) {
      mode = 'PLAY';
      playerX = WORLD_MAX_X - 1.6;
      timelineT = 13.2;
      prevTimelineT = timelineT;
    } else {
      timelineT = Math.min(13.2, timelineT + dt * 1.45);
      triggerTimelineAudio(prevTimelineT, timelineT, doorProppedOpen, false);
      tapeTransport.textContent = '▶ REPLAY';
      if (timelineT >= 13.18) {
        mode = 'PLAY';
      }
    }
  } else if (mode === 'CORRUPT') {
    stateTimer += dt;
    rainScale = 0;
    rewindMix = 0;
    tapeTransport.textContent = '!! ERROR';
    corruptOverlay.classList.remove('hidden');
    promptBtn.classList.add('hidden');
    rewindBanner.classList.remove('visible');
    audio.setTransportState(false, true);

    if (stateTimer < 0.25) {
      corruptAmount = lerp(0.2, 0.95, stateTimer / 0.25);
      corruptFlashFrame.classList.add('hidden');
      corruptMessage.classList.add('hidden');
    } else if (stateTimer < 0.42) {
      corruptAmount = 0.15;
      corruptFlashFrame.classList.remove('hidden');
      corruptMessage.classList.add('hidden');
    } else if (stateTimer < 2.35) {
      corruptAmount = 0.72;
      corruptFlashFrame.classList.add('hidden');
      corruptMessage.classList.remove('hidden');
    } else {
      corruptAmount = 0;
      punchLunge = 0;
      corruptOverlay.classList.add('hidden');
      corruptFlashFrame.classList.add('hidden');
      corruptMessage.classList.add('hidden');
      playerX = ENTRY_X;
      playerFacing = -1;
      timelineT = 13.0;
      prevTimelineT = timelineT;
      mode = 'PLAY';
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
      timelineT = 4.5;
      prevTimelineT = 4.5;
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
    rainScale = 0.4;
    tapeTransport.textContent = '❚❚ END';
  }

  const snapshot = evaluateTimeline(timelineT, doorProppedOpen, bulbReplaced);

  scene.updateRain(dt, rainScale);
  scene.applySnapshot(
    snapshot,
    playerX,
    playerWalkCycle,
    playerStride,
    playerFacing,
    showDetective,
    punchLunge,
    hasSpareBulb
  );

  const shotShake =
    !snapshot.bulbReplaced && timelineT >= T_SHOT && timelineT <= T_SHOT + 0.25
      ? 1 - (timelineT - T_SHOT) / 0.25
      : 0;
  const totalShake = Math.max(snapshot.doorShake * 0.65, shotShake * 1.1);
  scene.updateCamera(cameraModeBlend, playerX, totalShake, now / 1000);

  const ts = formatTimestamp(timelineT);
  tapeTimestamp.textContent = ts;
  rewindTimestamp.textContent = ts;

  if (mode === 'PLAY' && bulbModal.classList.contains('hidden')) {
    activePrompt = findNearestPrompt(playerX, snapshot, hasSpareBulb);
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
