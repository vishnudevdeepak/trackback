export const WORLD_MIN_X = 0;
export const WORLD_MAX_X = 31;
export const T_MIN = 0;
export const T_MAX = 14;

export const LAMP_X = 2.0;
export const ALCOVE_X = 9.6;
export const ENTRY_X = 10.8;
export const ARCH_LAMP_X = 18.02;
export const DOOR_X = 27.25;

export const T_COUPLE_EXIT_START = 5.2;
export const T_DOOR_SLAM = 6.0;
export const T_LAMP_FLICKER_START = 6.8;
export const T_LAMP_BLOW = 8.8;
export const T_MURDERER_EMERGE = 9.3;
export const T_SHOT = 12.0;

export type GameMode =
  | 'INTRO'
  | 'ENTRY_TRANSITION'
  | 'PLAY'
  | 'CORRUPT'
  | 'REPLAY_FAIL'
  | 'ENDING_TRANSITION'
  | 'ENDING'
  | 'ENDING_CARD';

export type InteractTargetId = 'arch_bulb' | 'door' | 'street_lamp' | 'murderer';

export interface InteractionPromptInfo {
  id: InteractTargetId;
  label: string;
  worldX: number;
  worldY: number;
  worldZ: number;
  danger: boolean;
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
  bulbReplaced: boolean;
  /** Door swing angle in radians: 0 = closed, ~1.45 = open */
  doorAngle: number;
  /** Vibration from door slam (0..1) */
  doorShake: number;
  /** Street lamp normalized brightness (0..1) */
  lampIntensity: number;
  /** Whether the faulty lamp bulb has gone out at this moment */
  lampBlown: boolean;
  couple: {
    x: number;
    z: number;
    walkCycle: number;
    facing: number;
    recoiling: number;
    visible: boolean;
  };
  murderer: {
    x: number;
    z: number;
    walkCycle: number;
    facing: number;
    aimAmount: number;
    muzzleFlash: number;
    retreating: boolean;
    visible: boolean;
  };
  pearls: PearlState[];
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * clamp(alpha, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

export function positionToTime(x: number): number {
  const norm = clamp((x - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X), 0, 1);
  return T_MIN + norm * (T_MAX - T_MIN);
}

export function timeToPosition(t: number): number {
  const norm = clamp((t - T_MIN) / (T_MAX - T_MIN), 0, 1);
  return WORLD_MIN_X + norm * (WORLD_MAX_X - WORLD_MIN_X);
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
 * The faulty street lamp bulb flickers and goes out automatically unless replaced (`bulbReplaced`).
 */
export function evaluateTimeline(
  t: number,
  doorProppedOpen: boolean,
  bulbReplaced: boolean
): TimelineSnapshot {
  const time = clamp(t, T_MIN, T_MAX);

  // 1. Theatre Door
  let doorAngle = 0;
  let doorShake = 0;
  if (doorProppedOpen) {
    doorAngle = 1.48;
  } else {
    if (time >= 5.2 && time < 5.72) {
      doorAngle = smoothstep(5.2, 5.68, time) * 1.25;
    } else if (time >= 5.72 && time < T_DOOR_SLAM) {
      const closeNorm = clamp((time - 5.72) / (T_DOOR_SLAM - 5.72), 0, 1);
      doorAngle = 1.25 * (1 - closeNorm * closeNorm);
    }
    if (time >= T_DOOR_SLAM && time < T_DOOR_SLAM + 0.35) {
      const decay = 1 - (time - T_DOOR_SLAM) / 0.35;
      doorShake = decay * Math.abs(Math.cos((time - T_DOOR_SLAM) * 58));
    }
  }

  // 2. Street Lamp (faulty bulb goes out automatically after flickering unless replaced)
  let lampIntensity = 1.0;
  let lampBlown = false;
  if (!bulbReplaced) {
    if (time >= T_LAMP_FLICKER_START && time < T_LAMP_BLOW) {
      const progress = (time - T_LAMP_FLICKER_START) / (T_LAMP_BLOW - T_LAMP_FLICKER_START);
      const wave = deterministicPulse(time, 36, 67);
      const cutoff = 0.22 + progress * 0.48;
      lampIntensity = wave < cutoff ? 0.05 + wave * 0.28 : 0.65 + wave * 0.35;
    } else if (time >= T_LAMP_BLOW) {
      lampBlown = true;
      lampIntensity = time < T_LAMP_BLOW + 0.35 ? 0.18 * (1 - (time - T_LAMP_BLOW) / 0.35) : 0.0;
    }
  }

  // 3. Couple (theatre patrons exit right-side theatre door and walk left along the street)
  let coupleX = DOOR_X - 0.2;
  let coupleZ = -1.9;
  let coupleWalk = 0;
  let coupleRecoiling = 0;
  const coupleVisible = time >= 5.15;

  if (time >= 5.15 && time < 6.2) {
    const u = smoothstep(5.15, 6.2, time);
    coupleX = lerp(DOOR_X - 0.2, 24.8, u);
    coupleZ = lerp(-1.85, 0.15, u);
    coupleWalk = time * 5.2;
  } else if (time >= 6.2) {
    if (bulbReplaced) {
      const u = clamp((time - 6.2) / 7.8, 0, 1);
      coupleX = lerp(24.8, 1.2, u);
      coupleZ = 0.15;
      coupleWalk = time * 5.2;
    } else {
      if (time < 11.2) {
        // Walk past the alley entrance (x = 9.6) before T_MURDERER_EMERGE (9.3)
        const rawU = clamp((time - 6.2) / 5.0, 0, 1);
        const u = Math.pow(rawU, 0.65);
        coupleX = lerp(24.8, 5.8, u);
        coupleZ = 0.15;
        coupleWalk = time * 5.2;
      } else {
        coupleX = 5.8;
        coupleZ = 0.15;
        coupleWalk = 11.2 * 5.2;
        if (time >= T_SHOT) {
          coupleRecoiling = smoothstep(T_SHOT, T_SHOT + 0.55, time);
          coupleX = 5.8 + coupleRecoiling * 0.55;
        }
      }
    }
  }

  // 4. Murderer (emerges from Backdrop 1's stone-bridge alley)
  let murdererX = ALCOVE_X;
  let murdererZ = -2.2;
  let murdererWalk = 0;
  let murdererFacing = -1;
  let aimAmount = 0;
  let muzzleFlash = 0;
  let retreating = false;
  let murdererVisible = false;

  if (time >= T_MURDERER_EMERGE) {
    murdererVisible = true;
    if (bulbReplaced) {
      if (time < 10.8) {
        const u = smoothstep(T_MURDERER_EMERGE, 10.8, time);
        murdererX = lerp(ALCOVE_X, 8.8, u);
        murdererZ = lerp(-2.1, -0.75, u);
        murdererWalk = time * 4.5;
      } else {
        retreating = true;
        murdererFacing = 1;
        const u = smoothstep(10.8, 13.4, time);
        murdererX = lerp(8.8, 11.2, u);
        murdererZ = lerp(-0.75, -2.9, u);
        murdererWalk = time * 4.5;
      }
    } else {
      if (time < 11.3) {
        const u = smoothstep(T_MURDERER_EMERGE, 11.3, time);
        murdererX = lerp(ALCOVE_X, 8.6, u);
        murdererZ = lerp(-2.1, 0.18, u);
        murdererWalk = time * 4.5;
      } else if (time < T_SHOT + 0.4) {
        murdererX = 8.6;
        murdererZ = 0.18;
        aimAmount = smoothstep(10.9, 11.6, time);
      } else {
        const u = smoothstep(T_SHOT + 0.4, 13.8, time);
        murdererX = lerp(8.6, 9.4, u);
        murdererZ = lerp(0.18, -0.25, u);
        aimAmount = 1 - smoothstep(T_SHOT + 0.4, T_SHOT + 1.1, time) * 0.7;
        murdererWalk = u > 0 && u < 1 ? time * 4.0 : 0;
      }

      if (time >= T_SHOT && time <= T_SHOT + 0.14) {
        muzzleFlash = 1 - (time - T_SHOT) / 0.14;
      }
    }
  }

  // 5. Scattering Pearls
  const pearls: PearlState[] = PEARL_OFFSETS.map((p, idx) => {
    if (bulbReplaced || time < T_SHOT) {
      return { x: coupleX - 0.1, y: 1.25, z: coupleZ + 0.1, visible: false };
    }
    const elapsed = time - T_SHOT;
    const duration = 0.75 + (idx % 4) * 0.1;
    const u = clamp(elapsed / duration, 0, 1);
    const px = lerp(coupleX - 0.15, coupleX - 0.15 - p.dx, u);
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
    doorProppedOpen,
    bulbReplaced,
    doorAngle,
    doorShake,
    lampIntensity,
    lampBlown,
    couple: {
      x: coupleX,
      z: coupleZ,
      walkCycle: coupleWalk,
      facing: -1,
      recoiling: coupleRecoiling,
      visible: coupleVisible,
    },
    murderer: {
      x: murdererX,
      z: murdererZ,
      walkCycle: murdererWalk,
      facing: murdererFacing,
      aimAmount,
      muzzleFlash,
      retreating,
      visible: murdererVisible,
    },
    pearls,
  };
}

/**
 * Enforces PRD rule: "Show only one prompt at a time, for the nearest object."
 */
export function findNearestPrompt(
  playerX: number,
  snapshot: TimelineSnapshot,
  hasSpareBulb: boolean
): InteractionPromptInfo | null {
  const candidates: Array<{ dist: number; info: InteractionPromptInfo }> = [];

  // Working bulb at the Archway Lantern
  if (!hasSpareBulb && !snapshot.bulbReplaced) {
    const archDist = Math.abs(playerX - ARCH_LAMP_X);
    if (archDist <= 2.0) {
      candidates.push({
        dist: archDist,
        info: {
          id: 'arch_bulb',
          label: 'Grab the bulb',
          worldX: ARCH_LAMP_X,
          worldY: 2.85,
          worldZ: -1.65,
          danger: false,
        },
      });
    }
  }

  // Red Theatre Door
  const doorDist = Math.abs(playerX - DOOR_X);
  if (doorDist <= 2.0) {
    candidates.push({
      dist: doorDist,
      info: {
        id: 'door',
        label: snapshot.doorProppedOpen ? 'Close door' : 'Open door',
        worldX: DOOR_X,
        worldY: 2.35,
        worldZ: -1.4,
        danger: false,
      },
    });
  }

  // Street Lamp (screw in working bulb if carrying it, otherwise inspect faulty bulb)
  if (!snapshot.bulbReplaced) {
    const lampDist = Math.abs(playerX - LAMP_X);
    if (lampDist <= 2.15) {
      candidates.push({
        dist: lampDist,
        info: {
          id: 'street_lamp',
          label: hasSpareBulb ? 'Screw it in' : 'Take a look',
          worldX: LAMP_X,
          worldY: 2.75,
          worldZ: -0.9,
          danger: false,
        },
      });
    }
  }

  // Murderer
  if (
    !snapshot.bulbReplaced &&
    snapshot.murderer.visible &&
    snapshot.murderer.z > -0.9
  ) {
    const murdererDist = Math.abs(playerX - snapshot.murderer.x);
    if (murdererDist <= 2.35) {
      candidates.push({
        dist: murdererDist,
        info: {
          id: 'murderer',
          label: 'Throw a punch',
          worldX: snapshot.murderer.x,
          worldY: 2.35,
          worldZ: snapshot.murderer.z,
          danger: true,
        },
      });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0].info;
}
