export const WORLD_MIN_X = 0;
export const WORLD_MAX_X = 28;
export const T_MIN = 0;
export const T_MAX = 14;

export const ENTRY_X = 1.6;
export const DOOR_X = 10.15;
export const FUSE_X = 12.65;
export const LAMP_X = 16.5;
export const ALCOVE_X = 24.8;

export const T_COUPLE_EXIT_START = 4.2;
export const T_DOOR_SLAM = 6.2;
export const T_FUSE_SPARK = 6.6;
export const T_LAMP_FLICKER_START = 7.2;
export const T_LAMP_BLOW = 8.8;
export const T_MURDERER_CROUCH_START = 7.6;
export const T_MURDERER_EMERGE = 9.2;
export const T_SHOT = 11.5;

export type GameMode =
  | 'PROLOGUE'
  | 'INTRO'
  | 'ENTRY_TRANSITION'
  | 'PLAY'
  | 'CORRUPT'
  | 'REPLAY_FAIL'
  | 'ENDING_TRANSITION'
  | 'ENDING'
  | 'ENDING_CARD';

export type InteractTargetId = 'fuse_box' | 'street_lamp' | 'murderer';

export type DetectiveAction =
  | 'none'
  | 'crouch_inspect'
  | 'shoot';

export interface InteractionPromptInfo {
  id: InteractTargetId;
  label: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  danger: boolean;
}

export interface CoupleState {
  x: number;
  z: number;
  walkCycle: number;
  facing: number;
  recoiling: number;
  visible: boolean;
}

export interface MurdererState {
  x: number;
  z: number;
  walkCycle: number;
  facing: number;
  crouching: boolean;
  aimAmount: number;
  muzzleFlash: number;
  retreating: boolean;
  visible: boolean;
}

export interface PearlState {
  x: number;
  y: number;
  z: number;
  visible: boolean;
}

export interface TimelineSnapshot {
  t: number;
  doorProppedOpen: boolean;
  lampRestored: boolean;
  fuseFixed: boolean;
  doorAngle: number;
  doorShake: number;
  fuseSpark: number;
  fuseTripped: boolean;
  lampIntensity: number;
  lampBlown: boolean;
  couple: CoupleState;
  murderer: MurdererState;
  pearls: PearlState[];
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/**
 * Maps detective x in [0, 28] to timeline t in [0, 14].
 * [0, 11.0] -> [0, 11.5] ensures the shooting happens at x = 11.0 BEFORE
 * the detective can reach the Fuse Box at FUSE_X = 12.65 (reach >= 11.35),
 * so in the first run the couple is killed first, forcing the player to
 * fix the fuse maze and rewind left past T_LAMP_BLOW (9.6) to save them.
 */
export function positionToTime(x: number): number {
  const cx = clamp(x, WORLD_MIN_X, WORLD_MAX_X);
  if (cx <= 11.0) return cx * (11.5 / 11.0);
  return 11.5 + ((cx - 11.0) / 17.0) * 2.5;
}

export function timeToPosition(t: number): number {
  const ct = clamp(t, T_MIN, T_MAX);
  if (ct <= 11.5) return ct * (11.0 / 11.5);
  return 11.0 + ((ct - 11.5) / 2.5) * 17.0;
}

function deterministicPulse(t: number, freq1: number, freq2: number): number {
  const s1 = Math.sin(t * freq1);
  const s2 = Math.cos(t * freq2 + 1.37);
  const s3 = Math.sin(t * (freq1 * 1.73) + 0.5);
  return clamp(0.5 + 0.25 * s1 + 0.15 * s2 + 0.1 * s3, 0, 1);
}

const PEARL_OFFSETS = Array.from({ length: 16 }, (_, i) => {
  const angle = i * 2.39996 + 0.4;
  const dist = 0.45 + ((i * 37) % 19) * 0.11;
  return {
    dx: Math.cos(angle) * dist * 1.35 + 0.45,
    dz: Math.sin(angle) * dist * 0.72,
    arcHeight: 0.75 + ((i * 13) % 7) * 0.12,
  };
});

/**
 * Pure deterministic evaluation of the alleyway at timeline `t`.
 * When `lampRestored` is true (player solved the Fuse Box maze and rewound left
 * before T_LAMP_BLOW), the streetlight stays lit and the shooting never occurs.
 */
export function evaluateTimeline(
  t: number,
  fuseFixed: boolean,
  lampRestored: boolean
): TimelineSnapshot {
  const time = clamp(t, T_MIN, T_MAX);

  // 1. Theatre Door (opens from inside as family exits 4.2..5.2, slams at 6.2)
  let doorAngle = 0;
  let doorShake = 0;
  if (time >= T_COUPLE_EXIT_START && time < 5.4) {
    doorAngle = smoothstep(T_COUPLE_EXIT_START, 5.15, time) * 1.25;
  } else if (time >= 5.4 && time < T_DOOR_SLAM) {
    const closeNorm = clamp((time - 5.4) / (T_DOOR_SLAM - 5.4), 0, 1);
    doorAngle = 1.25 * (1 - closeNorm * closeNorm);
  }
  if (time >= T_DOOR_SLAM && time < T_DOOR_SLAM + 0.36) {
    const decay = 1 - (time - T_DOOR_SLAM) / 0.36;
    doorShake = decay * Math.abs(Math.cos((time - T_DOOR_SLAM) * 58));
  }

  // 2. Fuse Box Electrical Disturbance
  let fuseSpark = 0;
  let fuseTripped = false;
  if (!lampRestored && time >= T_FUSE_SPARK) {
    fuseTripped = !fuseFixed;
    if (!fuseFixed && time < T_FUSE_SPARK + 1.15) {
      const envelope = 1 - (time - T_FUSE_SPARK) / 1.15;
      fuseSpark = envelope * deterministicPulse(time, 52, 91);
    }
  }

  // 3. Streetlight (responds to fuse box short unless lampRestored)
  let lampIntensity = 1.0;
  let lampBlown = false;
  if (!lampRestored) {
    if (time >= T_LAMP_FLICKER_START && time < T_LAMP_BLOW) {
      const progress =
        (time - T_LAMP_FLICKER_START) / (T_LAMP_BLOW - T_LAMP_FLICKER_START);
      const wave = deterministicPulse(time, 36, 67);
      const cutoff = 0.22 + progress * 0.48;
      lampIntensity = wave < cutoff ? 0.05 + wave * 0.28 : 0.65 + wave * 0.35;
    } else if (time >= T_LAMP_BLOW) {
      lampBlown = true;
      lampIntensity =
        time < T_LAMP_BLOW + 0.35 ? 0.18 * (1 - (time - T_LAMP_BLOW) / 0.35) : 0.0;
    }
  }

  // 4. Family (Man + Woman + Child):
  //    Exits Crown Theatre at t = 4.2 (BEFORE detective reaches the door) -> walks slowly
  //    to directly under Streetlight #04 (x = 16.25, LAMP_X = 16.5) by t = 11.2.
  let coupleX = DOOR_X;
  let coupleZ = -2.05;
  let coupleWalk = 0;
  const coupleFacing = 1;
  let coupleRecoiling = 0;
  const coupleVisible = time >= T_COUPLE_EXIT_START;

  if (time >= T_COUPLE_EXIT_START && time < 5.3) {
    const u = smoothstep(T_COUPLE_EXIT_START, 5.3, time);
    coupleX = lerp(DOOR_X, 11.15, u);
    coupleZ = lerp(-2.05, 0.15, u);
    coupleWalk = time * 4.2;
  } else if (time >= 5.3) {
    if (lampRestored) {
      coupleX =
        time <= 11.5
          ? 11.15 + ((time - 5.3) / (11.5 - 5.3)) * 5.0
          : 16.15 + (time - 11.5) * 4.6;
      coupleZ = 0.15;
      coupleWalk = time * 4.2;
    } else if (time < 11.2) {
      coupleX = 11.15 + ((time - 5.3) / (11.2 - 5.3)) * 4.7;
      coupleZ = 0.15;
      coupleWalk = time * 4.2;
    } else {
      coupleX = 15.85; // directly under Streetlight #04 (LAMP_X = 16.5)
      coupleZ = 0.15;
      coupleWalk = 11.2 * 4.2;
      if (time >= T_SHOT) {
        coupleRecoiling = smoothstep(T_SHOT, T_SHOT + 0.55, time);
        coupleX -= coupleRecoiling * 0.45;
      }
    }
  }

  // 5. Murderer: starts from right extreme, slowly lurks toward 18.2,
  //    crouches until the light goes out, then either shoots under Streetlight #04 or walks away right.
  let murdererX = 25.2;
  let murdererZ = -1.9;
  let murdererWalk = 0;
  let murdererFacing = -1;
  let murdererCrouching = false;
  let aimAmount = 0;
  let muzzleFlash = 0;
  let retreating = false;
  const murdererVisible = time >= 2.0;

  if (time < T_MURDERER_CROUCH_START) {
    const u = smoothstep(2.0, T_MURDERER_CROUCH_START, time);
    murdererX = lerp(25.2, 18.2, u);
    murdererZ = lerp(-1.9, -1.55, u);
    murdererFacing = -1;
    murdererWalk = u > 0 ? time * 3.0 : 0;
  } else if (lampRestored) {
    if (time < T_MURDERER_EMERGE) {
      murdererX = 18.2;
      murdererZ = -1.55;
      murdererFacing = -1;
      murdererCrouching = true;
    } else if (time < 11.25) {
      const u = smoothstep(T_MURDERER_EMERGE, 11.25, time);
      murdererX = lerp(18.2, 17.7, u);
      murdererZ = lerp(-1.55, -0.45, u);
      murdererFacing = -1;
      murdererWalk = time * 4.2;
    } else {
      retreating = true;
      murdererFacing = 1;
      const u = smoothstep(11.25, 13.8, time);
      murdererX = lerp(17.7, 28.2, u);
      murdererZ = lerp(-0.45, -2.5, u);
      murdererWalk = time * 4.6;
    }
  } else {
    if (time < T_MURDERER_EMERGE) {
      murdererX = 18.2;
      murdererZ = -1.55;
      murdererFacing = -1;
      murdererCrouching = true;
    } else if (time < 11.15) {
      const u = smoothstep(T_MURDERER_EMERGE, 11.15, time);
      murdererX = lerp(18.2, 17.55, u);
      murdererZ = lerp(-1.55, 0.18, u);
      murdererFacing = -1;
      murdererWalk = time * 6.2;
    } else if (time < T_SHOT + 0.4) {
      murdererX = 17.55;
      murdererZ = 0.18;
      murdererFacing = -1;
      aimAmount = smoothstep(11.15, 11.45, time);
    } else {
      const u = smoothstep(T_SHOT + 0.4, 13.8, time);
      murdererX = lerp(17.55, 22.8, u);
      murdererZ = lerp(0.18, -0.35, u);
      murdererFacing = u < 0.18 ? -1 : 1;
      aimAmount = 1 - smoothstep(T_SHOT + 0.4, T_SHOT + 0.9, time);
      murdererWalk = u > 0 && u < 1 ? time * 4.8 : 0;
    }

    if (time >= T_SHOT && time <= T_SHOT + 0.14) {
      muzzleFlash = 1 - (time - T_SHOT) / 0.14;
    }
  }

  // 6. Scattering Pearls
  const pearls: PearlState[] = PEARL_OFFSETS.map((p, idx) => {
    if (lampRestored || time < T_SHOT) {
      return { x: coupleX + 0.1, y: 1.25, z: coupleZ + 0.1, visible: false };
    }
    const elapsed = time - T_SHOT;
    const duration = 0.75 + (idx % 4) * 0.1;
    const u = clamp(elapsed / duration, 0, 1);
    const px = lerp(coupleX + 0.15, coupleX + 0.15 + p.dx, u);
    const pz = lerp(coupleZ + 0.1, coupleZ + 0.1 + p.dz, u);
    const arc = Math.sin(u * Math.PI) * p.arcHeight * (1 - u * 0.35);
    const baseY = lerp(1.25, 0.045, u * u);
    return {
      x: px,
      y: Math.max(0.045, baseY + arc * 0.45),
      z: pz,
      visible: true,
    };
  });

  return {
    t: time,
    doorProppedOpen: false,
    lampRestored,
    fuseFixed,
    doorAngle,
    doorShake,
    fuseSpark,
    fuseTripped,
    lampIntensity,
    lampBlown,
    couple: {
      x: coupleX,
      z: coupleZ,
      walkCycle: coupleWalk,
      facing: coupleFacing,
      recoiling: coupleRecoiling,
      visible: coupleVisible,
    },
    murderer: {
      x: murdererX,
      z: murdererZ,
      walkCycle: murdererWalk,
      facing: murdererFacing,
      crouching: murdererCrouching,
      aimAmount,
      muzzleFlash,
      retreating,
      visible: murdererVisible,
    },
    pearls,
  };
}

/**
 * Show only one prompt at a time.
 * On the first run after the CCTV video, NO other option is visible except
 * shooting the criminal once the streetlight goes out and he emerges.
 * On subsequent runs, punching/shooting the criminal is removed and the
 * fuse box + streetlight investigation options are active.
 */
export function findNearestPrompt(
  playerX: number,
  snapshot: TimelineSnapshot,
  firstRun: boolean
): InteractionPromptInfo | null {
  if (firstRun) {
    if (
      snapshot.lampBlown &&
      snapshot.murderer.visible &&
      snapshot.t >= T_MURDERER_EMERGE &&
      playerX <= snapshot.murderer.x + 1.0
    ) {
      return {
        id: 'murderer',
        label: 'Shoot criminal',
        worldX: snapshot.murderer.x,
        worldY: 2.35,
        worldZ: snapshot.murderer.z,
        danger: true,
      };
    }
    return null;
  }

  const candidates: Array<{ dist: number; info: InteractionPromptInfo }> = [];

  // Fuse Box beside Theatre Door (playerX >= 11.35 -> always after T_SHOT on investigation runs)
  if (!snapshot.fuseFixed) {
    const fuseDist = Math.abs(playerX - FUSE_X);
    if (fuseDist <= 1.3) {
      candidates.push({
        dist: fuseDist,
        info: {
          id: 'fuse_box',
          label: 'Fix the fuse',
          worldX: FUSE_X,
          worldY: 1.85,
          worldZ: -1.8,
          danger: false,
        },
      });
    }
  }

  // Streetlight #04 clue
  if (!snapshot.lampRestored) {
    const lampDist = Math.abs(playerX - LAMP_X);
    if (lampDist <= 2.0) {
      candidates.push({
        dist: lampDist,
        info: {
          id: 'street_lamp',
          label: 'Take a look',
          worldX: LAMP_X,
          worldY: 2.75,
          worldZ: -0.9,
          danger: false,
        },
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0].info;
}
