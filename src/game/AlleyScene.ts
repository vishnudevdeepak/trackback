import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RewindPostShader } from './rewindShader';
import {
  DOOR_X,
  DetectiveAction,
  ENTRY_X,
  FUSE_X,
  LAMP_X,
  T_COUPLE_EXIT_START,
  T_SHOT,
  TimelineSnapshot,
  lerp,
  smoothstep,
} from './timeline';

interface SpriteSheetLayer {
  tex: THREE.Texture;
  cols: number;
  rows: number;
  width: number;
  height: number;
  footOffsetY: number;
}

interface SpriteRig {
  root: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  contactShadow: THREE.Mesh;
  primary: SpriteSheetLayer;
  death?: SpriteSheetLayer;
}

function loadPixelSpriteTexture(loader: THREE.TextureLoader, url: string): THREE.Texture {
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeSpriteSheetLayer(
  baseTex: THREE.Texture,
  cols: number,
  rows: number,
  width: number,
  height: number,
  footOffsetY: number
): SpriteSheetLayer {
  const tex = baseTex.clone();
  tex.needsUpdate = true;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return { tex, cols, rows, width, height, footOffsetY };
}

function makeSpriteRig(options: {
  primary: SpriteSheetLayer;
  death?: SpriteSheetLayer;
  shadowTex: THREE.Texture;
}): SpriteRig {
  const root = new THREE.Group();

  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 0.64),
    new THREE.MeshBasicMaterial({
      map: options.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.005, 0);
  contactShadow.renderOrder = 1;
  root.add(contactShadow);

  const mat = new THREE.MeshStandardMaterial({
    map: options.primary.tex,
    emissiveMap: options.primary.tex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.24,
    roughness: 0.9,
    metalness: 0.02,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.scale.set(options.primary.width, options.primary.height, 1);
  mesh.position.set(0, options.primary.footOffsetY, 0);
  root.add(mesh);

  return {
    root,
    mesh,
    mat,
    contactShadow,
    primary: options.primary,
    death: options.death,
  };
}

function setSpriteFrame(
  rig: SpriteRig,
  layer: SpriteSheetLayer,
  row: number,
  col: number,
  facing: number
): void {
  if (rig.mat.map !== layer.tex) {
    rig.mat.map = layer.tex;
    rig.mat.emissiveMap = layer.tex;
    rig.mat.needsUpdate = true;
  }
  rig.mesh.scale.set(layer.width, layer.height, 1);
  rig.mesh.position.y = layer.footOffsetY;

  const uStep = 1 / layer.cols;
  const vStep = 1 / layer.rows;
  const flip = facing < 0;

  layer.tex.repeat.set(flip ? -uStep : uStep, vStep);
  layer.tex.offset.set(
    flip ? (col + 1) * uStep : col * uStep,
    1 - (row + 1) * vStep
  );
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgba(3, 5, 9, 0.78)');
  grad.addColorStop(0.45, 'rgba(4, 6, 11, 0.42)');
  grad.addColorStop(1.0, 'rgba(4, 6, 11, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createSoftPuddleMaskTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0.0, 'rgb(160, 160, 160)');
  grad.addColorStop(0.55, 'rgb(70, 70, 70)');
  grad.addColorStop(1.0, 'rgb(0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createDoorInteriorTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#140806');
  grad.addColorStop(0.45, '#3b150c');
  grad.addColorStop(0.85, '#6e2e16');
  grad.addColorStop(1.0, '#8d4722');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.42, h * 0.65, 4, w * 0.45, h * 0.68, w * 0.65);
  glow.addColorStop(0.0, 'rgba(255, 185, 102, 0.45)');
  glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDoorGlowTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft warm light fan spilling outward from the doorway threshold (top y=0 -> bottom y=h)
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.14, 4, w * 0.5, h * 0.36, w * 0.52);
  grad.addColorStop(0.0, 'rgba(255, 194, 118, 0.72)');
  grad.addColorStop(0.35, 'rgba(235, 138, 68, 0.36)');
  grad.addColorStop(0.72, 'rgba(180, 72, 34, 0.12)');
  grad.addColorStop(1.0, 'rgba(120, 40, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createArchedDoorShape(width: number, height: number, archDrop: number): THREE.Shape {
  const halfW = width * 0.5;
  const shoulderY = height - archDrop;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(halfW, shoulderY);
  shape.quadraticCurveTo(0, height + archDrop * 0.92, -halfW, shoulderY);
  shape.closePath();
  return shape;
}

function createArchedDoorFaceGeometry(
  width: number,
  height: number,
  archDrop: number
): THREE.ShapeGeometry {
  const shape = createArchedDoorShape(width, height, archDrop);
  const geo = new THREE.ShapeGeometry(shape, 24);
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  const halfW = width * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    uvs[i * 2] = (px + halfW) / width;
    uvs[i * 2 + 1] = py / height;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

function createCobblestoneTextures(): {
  colorTex: THREE.CanvasTexture;
  roughTex: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Damp dark mortar base
  cCtx.fillStyle = '#141920';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(190, 190, 190)';
  rCtx.fillRect(0, 0, size, size);

  const rows = 16;
  const rowH = size / rows;
  for (let row = 0; row < rows; row++) {
    const cols = 10 + (row % 2);
    const colW = size / cols;
    const offset = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const seed = row * 97 + ((col + cols) % cols) * 31;
      const rnd1 = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
      const rnd2 = Math.abs(Math.sin((seed + 17) * 78.233) * 23421.631) % 1;

      const x = col * colW + offset + 2.5;
      const y = row * rowH + 2.5;
      const w = colW - 5;
      const h = rowH - 5;

      // Dark wet slate cobbles with subtle warm stone variation
      const base = 32 + Math.floor(rnd1 * 20);
      const warm = rnd2 > 0.65 ? 7 : 0;
      const r = base + warm;
      const g = base + 3 + Math.floor(warm * 0.5);
      const b = base + 9 - Math.floor(warm * 0.3);

      cCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      cCtx.beginPath();
      cCtx.roundRect(x, y, w, h, 5);
      cCtx.fill();

      // Subtle top-edge wet sheen highlight on each cobble
      cCtx.fillStyle = `rgba(170, 195, 225, ${0.06 + rnd1 * 0.07})`;
      cCtx.fillRect(x + 2, y + 1, w - 4, 2);

      // Roughness: wet smooth cobble tops (low roughness 55..95)
      const roughVal = 55 + Math.floor(rnd2 * 45);
      rCtx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;
      rCtx.beginPath();
      rCtx.roundRect(x, y, w, h, 5);
      rCtx.fill();
    }
  }

  // Subtle wet surface grit & damp patches
  for (let i = 0; i < 650; i++) {
    const gx = ((Math.sin(i * 19.3) * 43758.5) % 1 + 1) % 1 * size;
    const gy = ((Math.sin(i * 47.1) * 23421.6) % 1 + 1) % 1 * size;
    cCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.08)';
    cCtx.fillRect(gx, gy, 3, 2);
  }

  const colorTex = new THREE.CanvasTexture(colorCanvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.wrapS = THREE.RepeatWrapping;
  colorTex.wrapT = THREE.RepeatWrapping;

  const roughTex = new THREE.CanvasTexture(roughCanvas);
  roughTex.wrapS = THREE.RepeatWrapping;
  roughTex.wrapT = THREE.RepeatWrapping;

  return { colorTex, roughTex };
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export class AlleyScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly composer: EffectComposer;
  public readonly postPass: ShaderPass;

  private detective: SpriteRig;
  private coupleMan: SpriteRig;
  private coupleWoman: SpriteRig;
  private coupleChild: SpriteRig;
  private murderer: SpriteRig;
  private pearlMeshes: THREE.Mesh[] = [];

  private backdropUniforms: {
    uLeftTex: { value: THREE.Texture };
    uRightTex: { value: THREE.Texture };
    uEmissiveScale: { value: number };
    uLampIntensity: { value: number };
  };
  private groundUniforms: {
    uLeftTex: { value: THREE.Texture };
    uRightTex: { value: THREE.Texture };
    uEmissiveScale: { value: number };
    uLampIntensity: { value: number };
  };

  private archLight: THREE.PointLight;

  private fuseLedMat: THREE.MeshStandardMaterial;
  private fuseSparkMat: THREE.MeshBasicMaterial;
  private fuseSparkCore: THREE.Mesh;
  private fuseSparkLight: THREE.PointLight;
  private fuseArcLines: THREE.Line[] = [];

  private doorPivot: THREE.Group;
  private doorWedge: THREE.Mesh;
  private doorWallGroup: THREE.Group;
  private doorSpillLight: THREE.SpotLight;
  private doorWarmLight: THREE.PointLight;
  private doorGroundGlowMat: THREE.MeshBasicMaterial;

  private streetSpotLight: THREE.SpotLight;
  private streetFillLight: THREE.PointLight;
  private streetBounceLight: THREE.PointLight;
  private lampBulbMat: THREE.MeshStandardMaterial;
  private lampConeMat: THREE.ShaderMaterial;
  private puddleMat: THREE.MeshStandardMaterial;
  private puddleGlintMat: THREE.MeshBasicMaterial;
  private muzzleLight: THREE.PointLight;

  private rainGroup: THREE.Group;
  private rainOffsets: Float32Array;
  private rainBaseOffsets: Float32Array;
  private rainStyles: Float32Array;
  private rainOffsetAttr!: THREE.InstancedBufferAttribute;
  private rainMat!: THREE.ShaderMaterial;
  private readonly rainCount = 1100;

  private splashOffsets: Float32Array;
  private splashParams: Float32Array;
  private splashBasePhases: Float32Array;
  private splashOffsetAttr!: THREE.InstancedBufferAttribute;
  private splashParamAttr!: THREE.InstancedBufferAttribute;
  private splashMat!: THREE.ShaderMaterial;
  private readonly splashCount = 90;

  private fgLayer: THREE.Group;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1320);
    this.scene.fog = new THREE.FogExp2(0x101826, 0.011);

    this.camera = new THREE.PerspectiveCamera(
      40,
      window.innerWidth / window.innerHeight,
      0.1,
      100
    );

    const hemiLight = new THREE.HemisphereLight(0x94b5e3, 0x2e3c52, 2.0);
    this.scene.add(hemiLight);

    const moonRim = new THREE.DirectionalLight(0xa8c5f0, 1.6);
    moonRim.position.set(10, 14, 12);
    this.scene.add(moonRim);

    const frontFill = new THREE.DirectionalLight(0x88a6d4, 0.85);
    frontFill.position.set(14, 5, 14);
    this.scene.add(frontFill);

    // Load the two gothic alleyway backdrop photos
    const loader = new THREE.TextureLoader();

    const leftTex = loader.load('/assets/backdrop-left.jpg');
    leftTex.colorSpace = THREE.SRGBColorSpace;
    leftTex.wrapS = THREE.ClampToEdgeWrapping;
    leftTex.wrapT = THREE.ClampToEdgeWrapping;

    const rightTex = loader.load('/assets/backdrop-right.jpg');
    rightTex.colorSpace = THREE.SRGBColorSpace;
    rightTex.wrapS = THREE.ClampToEdgeWrapping;
    rightTex.wrapT = THREE.ClampToEdgeWrapping;

    const { colorTex: cobbleColorTex, roughTex: cobbleRoughTex } = createCobblestoneTextures();
    const contactShadowTex = createContactShadowTexture();
    const puddleMaskTex = createSoftPuddleMaskTexture();

    this.backdropUniforms = {
      uLeftTex: { value: leftTex },
      uRightTex: { value: rightTex },
      uEmissiveScale: { value: 0.78 },
      uLampIntensity: { value: 1.0 },
    };

    // Unified vertical backdrop wall at z = -2.2, seated cleanly at y = 0 (building base line)
    // Oversized (58m x 14m) so no edges or gaps appear at any viewport size or camera angle
    const backdropMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.0,
      roughness: 0.76,
      metalness: 0.06,
    });
    backdropMat.onBeforeCompile = (shader) => {
      shader.uniforms.uLeftTex = this.backdropUniforms.uLeftTex;
      shader.uniforms.uRightTex = this.backdropUniforms.uRightTex;
      shader.uniforms.uEmissiveScale = this.backdropUniforms.uEmissiveScale;
      shader.uniforms.uLampIntensity = this.backdropUniforms.uLampIntensity;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWorldPosCustom;'
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvWorldPosCustom = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uLeftTex;
          uniform sampler2D uRightTex;
          uniform float uEmissiveScale;
          uniform float uLampIntensity;
          varying vec3 vWorldPosCustom;

          vec3 sampleBackdropWall(vec3 wp) {
            // Left photo trimmed at uL <= 0.905 so the painted edge lamppost beside the seam is excluded
            float uL = 0.015 + ((wp.x + 0.9) / 15.8) * 0.970;
            float vL = 0.165 + (wp.y / 5.45) * 0.790;
            vec3 colL = texture2D(uLeftTex, vec2(clamp(uL, 0.015, 0.905), clamp(vL, 0.165, 0.955))).rgb;

            // Right photo: shifted slightly left to join cleanly at x ~ 13.5 without any duplicate post
            float uR = 0.095 + ((wp.x - 13.25) / 18.75) * 0.875;
            float vR = 0.322 + (wp.y / 5.85) * 0.613;
            vec3 colR = texture2D(uRightTex, vec2(clamp(uR, 0.095, 0.970), clamp(vR, 0.322, 0.935))).rgb;

            float sideBlend = smoothstep(13.05, 13.85, wp.x);
            vec3 wall = mix(colL, colR, sideBlend);

            // Soft darkened architectural pilaster seam around x = 13.45
            float seamShadow = 1.0 - 0.32 * exp(-pow((wp.x - 13.45) / 0.28, 2.0));
            wall *= seamShadow;

            // Fade smoothly into dark stormy sky/wings outside photo bounds
            float topBound = mix(5.45, 5.85, sideBlend);
            float topFade = smoothstep(topBound - 0.8, topBound + 1.8, wp.y);
            float leftFade = smoothstep(-0.2, -3.2, wp.x);
            float rightFade = smoothstep(31.2, 34.8, wp.x);
            float edgeFade = clamp(max(topFade, max(leftFade, rightFade)), 0.0, 1.0);

            vec3 nightVoid = vec3(0.002, 0.004, 0.008);
            return mix(wall, nightVoid, edgeFade * 0.96);
          }`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 wallAlbedo = sampleBackdropWall(vWorldPosCustom);
          diffuseColor.rgb *= wallAlbedo;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance = sampleBackdropWall(vWorldPosCustom) * uEmissiveScale;`
        );
    };

    const backdropWall = new THREE.Mesh(new THREE.PlaneGeometry(58, 14), backdropMat);
    backdropWall.position.set(15, 7, -2.2);
    backdropWall.receiveShadow = true;
    this.scene.add(backdropWall);

    // Camera-Projected Wet Street Floor (continues painted street from z=-2.2 toward camera,
    // then seamlessly blends into matching wet cobblestone texture in the foreground)
    this.groundUniforms = {
      uLeftTex: { value: leftTex },
      uRightTex: { value: rightTex },
      uEmissiveScale: { value: 0.72 },
      uLampIntensity: { value: 1.0 },
    };

    const groundMat = new THREE.MeshStandardMaterial({
      map: cobbleColorTex,
      roughnessMap: cobbleRoughTex,
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.0,
      roughness: 0.95,
      metalness: 0.22,
    });
    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.uLeftTex = this.groundUniforms.uLeftTex;
      shader.uniforms.uRightTex = this.groundUniforms.uRightTex;
      shader.uniforms.uEmissiveScale = this.groundUniforms.uEmissiveScale;
      shader.uniforms.uLampIntensity = this.groundUniforms.uLampIntensity;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vWorldPosCustom;'
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvWorldPosCustom = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uLeftTex;
          uniform sampler2D uRightTex;
          uniform float uEmissiveScale;
          uniform float uLampIntensity;
          varying vec3 vWorldPosCustom;

          vec4 evalProjectedFloor(vec3 wp, vec3 cobbleCol) {
            // Perspective camera projection from eye height 1.95 at z = 9.2 onto wall plane z = -2.2
            float zDist = max(0.0, wp.z + 2.2);
            float denom = max(0.35, 9.2 - wp.z);
            float yProj = -1.95 * (zDist / denom);

            float uL = 0.015 + ((wp.x + 0.9) / 15.8) * 0.970;
            float vL = 0.165 + (yProj / 5.45) * 0.790;
            vec3 projL = texture2D(uLeftTex, vec2(clamp(uL, 0.015, 0.905), clamp(vL, 0.102, 0.165))).rgb;
            vec3 edgeL = texture2D(uLeftTex, vec2(clamp(uL, 0.015, 0.905), 0.132)).rgb;

            float uR = 0.095 + ((wp.x - 13.25) / 18.75) * 0.875;
            float vR = 0.322 + (yProj / 5.85) * 0.613;
            vec3 projR = texture2D(uRightTex, vec2(clamp(uR, 0.095, 0.970), clamp(vR, 0.125, 0.322))).rgb;
            vec3 edgeR = texture2D(uRightTex, vec2(clamp(uR, 0.095, 0.970), 0.168)).rgb;

            float sideBlend = smoothstep(13.05, 13.85, wp.x);
            vec3 projCol = mix(projL, projR, sideBlend);
            vec3 edgeCol = mix(edgeL, edgeR, sideBlend);

            // Fade from projected painting into wet cobblestones where painted street ends
            float wL = smoothstep(0.102, 0.155, vL);
            float wR = smoothstep(0.125, 0.195, vR);
            float wV = mix(wL, wR, sideBlend);
            float wX = smoothstep(-3.0, -0.4, wp.x) * (1.0 - smoothstep(31.2, 34.2, wp.x));
            float projWeight = clamp(wV * wX, 0.0, 1.0);

            // Color- and brightness-match cobblestone texture to the projected painting's local street tone
            vec3 cobbleTinted = cobbleCol * mix(vec3(1.0), clamp(edgeCol / vec3(0.055), 0.45, 2.2), 0.65);
            float wingDarken = 1.0 - 0.55 * max(smoothstep(-0.5, -4.5, wp.x), smoothstep(31.5, 35.5, wp.x));
            cobbleTinted *= wingDarken;

            vec3 finalCol = mix(cobbleTinted, projCol, projWeight);
            return vec4(finalCol, projWeight);
          }`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 tiledCobble = texture2D(map, vWorldPosCustom.xz * 0.55).rgb;
          vec4 floorEval = evalProjectedFloor(vWorldPosCustom, tiledCobble);
          diffuseColor.rgb = floorEval.rgb;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          #ifdef USE_ROUGHNESSMAP
            roughnessFactor = roughness * texture2D(roughnessMap, vWorldPosCustom.xz * 0.55).g;
          #endif`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float seamMatch = mix(0.62, 1.0, floorEval.a);
          totalEmissiveRadiance = floorEval.rgb * uEmissiveScale * seamMatch;`
        );
    };

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(58, 24), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(15, 0, 9.8);
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.puddleMat = new THREE.MeshStandardMaterial({
      color: 0x32435c,
      alphaMap: puddleMaskTex,
      transparent: true,
      roughness: 0.04,
      metalness: 0.94,
      emissive: 0x3b280e,
      emissiveIntensity: 0.45,
      depthWrite: false,
    });
    for (const [px, pz, rx, rz] of [
      [16.2, 0.28, 2.3, 0.9],
      [20.2, -0.25, 2.0, 0.8],
      [9.8, 0.35, 1.5, 0.6],
    ]) {
      const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 24), this.puddleMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.scale.set(rx, rz, 1);
      puddle.position.set(px, 0.003, pz);
      puddle.receiveShadow = true;
      this.scene.add(puddle);
    }

    // Specular reflection bloom on wet cobblestones under the street lamp
    this.puddleGlintMat = new THREE.MeshBasicMaterial({
      color: 0xffcf78,
      alphaMap: puddleMaskTex,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const puddleGlint = new THREE.Mesh(new THREE.CircleGeometry(2.6, 24), this.puddleGlintMat);
    puddleGlint.rotation.x = -Math.PI / 2;
    puddleGlint.scale.set(1.25, 0.55, 1);
    puddleGlint.position.set(LAMP_X + 0.35, 0.014, 0.12);
    this.scene.add(puddleGlint);

    // Subtle warm archway bounce light (painted wall lantern on backdrop-left)
    this.archLight = new THREE.PointLight(0xffb85c, 22, 11, 2);
    this.archLight.position.set(1.8, 2.7, -1.25);
    this.scene.add(this.archLight);

    // Fuse Box & Electrical Conduit running between Theatre Door (10.15) and Streetlight (16.5)
    const fuseGroup = new THREE.Group();
    fuseGroup.position.set(FUSE_X, 1.48, -2.06);
    this.scene.add(fuseGroup);

    const fuseBoxMat = new THREE.MeshStandardMaterial({
      color: 0x252c35,
      metalness: 0.62,
      roughness: 0.42,
    });
    const fuseHousing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.18), fuseBoxMat);
    fuseHousing.castShadow = true;
    fuseGroup.add(fuseHousing);

    const fuseStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.06, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xe38a2d, emissive: 0x451a05 })
    );
    fuseStripe.position.set(0, 0.21, 0.095);
    fuseGroup.add(fuseStripe);

    this.fuseLedMat = new THREE.MeshStandardMaterial({
      color: 0x55f092,
      emissive: 0x42e07c,
      emissiveIntensity: 2.2,
    });
    const fuseLed = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), this.fuseLedMat);
    fuseLed.position.set(0.12, 0.12, 0.1);
    fuseGroup.add(fuseLed);

    // Conduit pipe visually linking Theatre Door frame -> Fuse Box -> Streetlight base
    const conduitMat = new THREE.MeshStandardMaterial({
      color: 0x1e252d,
      metalness: 0.7,
      roughness: 0.4,
    });
    const doorToFusePipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, FUSE_X - DOOR_X - 0.6, 8),
      conduitMat
    );
    doorToFusePipe.rotation.z = Math.PI / 2;
    doorToFusePipe.position.set((DOOR_X + 0.6 + FUSE_X) * 0.5, 1.48, -2.12);
    this.scene.add(doorToFusePipe);

    const fuseToLampPipe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, LAMP_X - FUSE_X, 8),
      conduitMat
    );
    fuseToLampPipe.rotation.z = Math.PI / 2;
    fuseToLampPipe.position.set((FUSE_X + LAMP_X) * 0.5, 0.18, -1.62);
    this.scene.add(fuseToLampPipe);

    this.fuseSparkMat = new THREE.MeshBasicMaterial({
      color: 0x9de8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.fuseSparkCore = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), this.fuseSparkMat);
    this.fuseSparkCore.position.set(0, -0.04, 0.14);
    fuseGroup.add(this.fuseSparkCore);

    for (let i = 0; i < 3; i++) {
      const pts = [
        new THREE.Vector3(0, 0, 0.12),
        new THREE.Vector3((i - 1) * 0.14, -0.15, 0.22),
        new THREE.Vector3((i - 1) * 0.24, -0.35, 0.18),
      ];
      const arcGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const arcLine = new THREE.Line(
        arcGeo,
        new THREE.LineBasicMaterial({
          color: 0xbef0ff,
          transparent: true,
          opacity: 0,
        })
      );
      arcLine.visible = false;
      fuseGroup.add(arcLine);
      this.fuseArcLines.push(arcLine);
    }

    this.fuseSparkLight = new THREE.PointLight(0x7be0ff, 0, 8, 2);
    this.fuseSparkLight.position.set(FUSE_X, 1.45, -1.45);
    this.scene.add(this.fuseSparkLight);

    // ARCHED GLASS THEATRE DOOR aligned under the red awning in Backdrop 2
    const doorTex = loader.load('/assets/theatre-door.png');
    doorTex.colorSpace = THREE.SRGBColorSpace;
    const doorGlowTex = createDoorGlowTexture();

    const doorW = 1.54;
    const doorH = 2.46;
    const doorArchDrop = (24 / 217) * doorH;
    const doorThickness = 0.08;

    this.doorWallGroup = new THREE.Group();
    this.doorWallGroup.position.set(DOOR_X, 0, -2.14);
    this.scene.add(this.doorWallGroup);

    const doorBackdropRecess = new THREE.Mesh(
      createArchedDoorFaceGeometry(doorW * 0.98, doorH * 0.99, doorArchDrop),
      new THREE.MeshBasicMaterial({ map: createDoorInteriorTexture() })
    );
    doorBackdropRecess.position.set(0, 0, -0.04);
    this.doorWallGroup.add(doorBackdropRecess);

    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(-doorW * 0.5, 0, 0.02);
    this.doorWallGroup.add(this.doorPivot);

    const doorBodyGeo = new THREE.ExtrudeGeometry(
      createArchedDoorShape(doorW, doorH, doorArchDrop),
      { depth: doorThickness, bevelEnabled: false, curveSegments: 24 }
    );
    doorBodyGeo.translate(0, 0, -doorThickness * 0.5);
    const doorWoodMat = new THREE.MeshStandardMaterial({
      color: 0x18100d,
      roughness: 0.85,
      metalness: 0.08,
    });
    const doorBody = new THREE.Mesh(doorBodyGeo, doorWoodMat);
    doorBody.position.set(doorW * 0.5, 0, 0);
    doorBody.castShadow = true;
    doorBody.receiveShadow = true;
    this.doorPivot.add(doorBody);

    const doorFaceGeo = createArchedDoorFaceGeometry(doorW, doorH, doorArchDrop);
    const doorFaceMat = new THREE.MeshStandardMaterial({
      map: doorTex,
      emissiveMap: doorTex,
      emissive: new THREE.Color(0xffcf9e),
      emissiveIntensity: 0.78,
      roughness: 0.88,
      metalness: 0.04,
      transparent: true,
      alphaTest: 0.2,
    });
    const doorFrontFace = new THREE.Mesh(doorFaceGeo, doorFaceMat);
    doorFrontFace.position.set(doorW * 0.5, 0, doorThickness * 0.5 + 0.004);
    this.doorPivot.add(doorFrontFace);

    const doorBackFace = new THREE.Mesh(doorFaceGeo, doorFaceMat);
    doorBackFace.rotation.y = Math.PI;
    doorBackFace.position.set(doorW * 0.5, 0, -doorThickness * 0.5 - 0.004);
    this.doorPivot.add(doorBackFace);

    this.doorWedge = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.12, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xb82e28, emissive: 0x3b0b09 })
    );
    this.doorWedge.position.set(-0.62, 0.06, 1.25);
    this.doorWedge.visible = false;
    this.doorWallGroup.add(this.doorWedge);

    // Soft warm glow spilling onto the cobblestones from the door's glass panes & bulbs
    this.doorGroundGlowMat = new THREE.MeshBasicMaterial({
      map: doorGlowTex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const doorGroundGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.7), this.doorGroundGlowMat);
    doorGroundGlow.rotation.x = -Math.PI / 2;
    doorGroundGlow.position.set(0, 0.008, 1.15);
    this.doorWallGroup.add(doorGroundGlow);

    this.doorWarmLight = new THREE.PointLight(0xffad5c, 4.8, 6.5, 2);
    this.doorWarmLight.position.set(DOOR_X, 0.65, -1.35);
    this.scene.add(this.doorWarmLight);

    // Warm interior spill light intensifying when theatre exit door opens
    this.doorSpillLight = new THREE.SpotLight(0xffb55e, 3.0, 12, Math.PI / 3, 0.75, 2);
    this.doorSpillLight.position.set(DOOR_X, 2.1, -2.35);
    this.doorSpillLight.target.position.set(DOOR_X, 0, 0.5);
    this.scene.add(this.doorSpillLight);
    this.scene.add(this.doorSpillLight.target);

    // STREET LAMP (physically-based inverse-square light + soft volumetric cone + wet bounce)
    const lampGroup = new THREE.Group();
    lampGroup.position.set(LAMP_X, 0, -1.15);
    this.scene.add(lampGroup);

    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x1d232d,
      metalness: 0.72,
      roughness: 0.38,
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 5.2, 10), ironMat);
    pole.position.set(0, 2.6, 0);
    pole.castShadow = true;
    lampGroup.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.15), ironMat);
    arm.position.set(0, 5.15, 0.52);
    lampGroup.add(arm);

    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.25, 12), ironMat);
    hood.position.set(0, 5.02, 1.05);
    lampGroup.add(hood);

    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff5d6,
      emissive: 0xffc668,
      emissiveIntensity: 3.2,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), this.lampBulbMat);
    bulb.position.set(0, 4.88, 1.05);
    lampGroup.add(bulb);

    // Volumetric soft-edge light beam shader (Fresnel edge fade + inverse-square height attenuation)
    this.lampConeMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffd285) },
        uIntensity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.7);
          float vertical = pow(clamp(vUv.y, 0.0, 1.0), 1.35);
          float topFade = smoothstep(1.0, 0.92, vUv.y);
          float alpha = fresnel * vertical * topFade * 0.24 * uIntensity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const lightCone = new THREE.Mesh(
      new THREE.ConeGeometry(3.8, 5.0, 32, 1, true),
      this.lampConeMat
    );
    lightCone.position.set(0, 2.42, 1.05);
    lampGroup.add(lightCone);

    this.streetSpotLight = new THREE.SpotLight(0xffd07a, 240, 26, Math.PI / 2.5, 0.72, 2);
    this.streetSpotLight.position.set(LAMP_X, 4.85, -0.1);
    this.streetSpotLight.target.position.set(LAMP_X + 0.5, 0, 0.25);
    this.streetSpotLight.castShadow = true;
    this.streetSpotLight.shadow.mapSize.set(2048, 2048);
    this.streetSpotLight.shadow.bias = -0.0003;
    this.streetSpotLight.shadow.normalBias = 0.02;
    this.scene.add(this.streetSpotLight);
    this.scene.add(this.streetSpotLight.target);

    this.streetFillLight = new THREE.PointLight(0xffc66b, 32, 18, 2);
    this.streetFillLight.position.set(LAMP_X, 3.8, 0.9);
    this.scene.add(this.streetFillLight);

    // Physical wet-cobblestone bounce light illuminating character undersides & Crown Theatre front
    this.streetBounceLight = new THREE.PointLight(0xffbe5c, 16, 12, 2);
    this.streetBounceLight.position.set(LAMP_X + 0.4, 0.35, 0.4);
    this.scene.add(this.streetBounceLight);

    // Pixel-art Sprite Characters (detective_sheet, thief_sheet, sheet_1x, death_sheet)
    const detSheetBase = loadPixelSpriteTexture(loader, '/assets/detective_sheet.png');
    const thiefSheetBase = loadPixelSpriteTexture(loader, '/assets/thief_sheet.png');
    const coupleSheetBase = loadPixelSpriteTexture(loader, '/assets/sheet_1x.png');
    const deathSheetBase = loadPixelSpriteTexture(loader, '/assets/death_sheet.png');

    const spriteH = 2.08;
    const childH = 1.62;
    const detFootY = spriteH * (0.5 - 1.5 / 64);
    const coupleFootY = spriteH * (0.5 - 2.5 / 64);
    const childFootY = childH * (0.5 - 2.5 / 64);
    const deathFootY = spriteH * (0.5 - 1.0 / 64);

    this.detective = makeSpriteRig({
      primary: makeSpriteSheetLayer(detSheetBase, 8, 11, spriteH, spriteH, detFootY),
      shadowTex: contactShadowTex,
    });
    this.detective.root.position.set(ENTRY_X, 0, 0.55);
    this.scene.add(this.detective.root);

    this.coupleMan = makeSpriteRig({
      primary: makeSpriteSheetLayer(coupleSheetBase, 8, 15, (40 / 64) * spriteH, spriteH, coupleFootY),
      death: makeSpriteSheetLayer(deathSheetBase, 5, 2, spriteH, spriteH, deathFootY),
      shadowTex: contactShadowTex,
    });
    this.scene.add(this.coupleMan.root);

    this.coupleWoman = makeSpriteRig({
      primary: makeSpriteSheetLayer(coupleSheetBase, 8, 15, (40 / 64) * spriteH, spriteH, coupleFootY),
      death: makeSpriteSheetLayer(deathSheetBase, 5, 2, spriteH, spriteH, deathFootY),
      shadowTex: contactShadowTex,
    });
    this.scene.add(this.coupleWoman.root);

    this.coupleChild = makeSpriteRig({
      primary: makeSpriteSheetLayer(coupleSheetBase, 8, 15, (40 / 64) * childH, childH, childFootY),
      shadowTex: contactShadowTex,
    });
    this.coupleChild.contactShadow.scale.set(0.78, 1, 0.78);
    this.scene.add(this.coupleChild.root);

    this.murderer = makeSpriteRig({
      primary: makeSpriteSheetLayer(thiefSheetBase, 8, 9, spriteH, spriteH, detFootY),
      shadowTex: contactShadowTex,
    });
    this.scene.add(this.murderer.root);

    this.muzzleLight = new THREE.PointLight(0xffc96b, 0, 8);
    this.scene.add(this.muzzleLight);

    // 16 Scattering Pearls
    const pearlGeo = new THREE.SphereGeometry(0.045, 10, 10);
    const pearlMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x444440,
      roughness: 0.18,
      metalness: 0.25,
    });
    for (let i = 0; i < 16; i++) {
      const p = new THREE.Mesh(pearlGeo, pearlMat);
      p.visible = false;
      this.scene.add(p);
      this.pearlMeshes.push(p);
    }

    // Foreground placeholder silhouettes hidden (rightCrate was the black foreground box)
    this.fgLayer = new THREE.Group();
    this.fgLayer.visible = false;
    this.scene.add(this.fgLayer);
    this.buildParallaxForeground();

    // Realistic Instanced Rain Droplets + Wet Street Splash Ripples
    this.rainGroup = new THREE.Group();
    this.scene.add(this.rainGroup);
    this.rainOffsets = new Float32Array(this.rainCount * 3);
    this.rainBaseOffsets = new Float32Array(this.rainCount * 3);
    this.rainStyles = new Float32Array(this.rainCount * 4);
    this.splashOffsets = new Float32Array(this.splashCount * 3);
    this.splashParams = new Float32Array(this.splashCount * 4);
    this.splashBasePhases = new Float32Array(this.splashCount);
    this.initRain();
    this.buildRainMeshes();

    // Post-processing Composer (Tone mapping + sRGB OutputPass before sRGB-space RewindPostShader)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new OutputPass());
    this.postPass = new ShaderPass(RewindPostShader);
    this.composer.addPass(this.postPass);
  }

  private buildParallaxForeground(): void {
    const fgMat = new THREE.MeshStandardMaterial({
      color: 0x07090d,
      roughness: 0.95,
    });

    const fencePost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.18), fgMat);
    fencePost.position.set(5.0, 0.48, 3.6);
    this.fgLayer.add(fencePost);

    const pipePost = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 6.5, 8), fgMat);
    pipePost.position.set(14.1, 3.25, 4.1);
    this.fgLayer.add(pipePost);

    const rightCrate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.78, 0.7), fgMat);
    rightCrate.position.set(22.4, 0.39, 3.7);
    this.fgLayer.add(rightCrate);
  }

  private initRain(): void {
    for (let i = 0; i < this.rainCount; i++) {
      const idx3 = i * 3;
      const bx = -2 + seededRandom(i * 7 + 1) * 34;
      const by = seededRandom(i * 7 + 2) * 9.5;
      const bz = -1.8 + seededRandom(i * 7 + 3) * 6.2;
      this.rainBaseOffsets[idx3] = bx;
      this.rainBaseOffsets[idx3 + 1] = by;
      this.rainBaseOffsets[idx3 + 2] = bz;
      this.rainOffsets[idx3] = bx;
      this.rainOffsets[idx3 + 1] = by;
      this.rainOffsets[idx3 + 2] = bz;

      const idx4 = i * 4;
      this.rainStyles[idx4] = 0.75 + seededRandom(i * 7 + 4) * 0.6; // speedMult
      this.rainStyles[idx4 + 1] = 0.2 + seededRandom(i * 7 + 5) * 0.32; // length
      this.rainStyles[idx4 + 2] = 0.014 + seededRandom(i * 7 + 6) * 0.015; // width
      this.rainStyles[idx4 + 3] = 0.32 + seededRandom(i * 7 + 7) * 0.45; // alpha
    }

    for (let i = 0; i < this.splashCount; i++) {
      const idx3 = i * 3;
      this.splashOffsets[idx3] = 0.5 + seededRandom(i * 11 + 1) * 27.0;
      this.splashOffsets[idx3 + 1] = 0.016;
      this.splashOffsets[idx3 + 2] = -1.4 + seededRandom(i * 11 + 2) * 3.4;

      const idx4 = i * 4;
      const basePhase = seededRandom(i * 11 + 3);
      this.splashBasePhases[i] = basePhase;
      this.splashParams[idx4] = basePhase; // phase 0..1
      this.splashParams[idx4 + 1] = 1.4 + seededRandom(i * 11 + 4) * 1.1; // speed
      this.splashParams[idx4 + 2] = 0.13 + seededRandom(i * 11 + 5) * 0.14; // maxRadius
      this.splashParams[idx4 + 3] = 0.25 + seededRandom(i * 11 + 6) * 0.32; // alpha
    }
  }

  private buildRainMeshes(): void {
    const basePlane = new THREE.PlaneGeometry(1, 1);
    const rainGeo = new THREE.InstancedBufferGeometry();
    rainGeo.index = basePlane.index;
    rainGeo.attributes.position = basePlane.attributes.position;
    rainGeo.attributes.uv = basePlane.attributes.uv;
    rainGeo.instanceCount = this.rainCount;

    this.rainOffsetAttr = new THREE.InstancedBufferAttribute(this.rainOffsets, 3);
    this.rainOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('aOffset', this.rainOffsetAttr);
    rainGeo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(this.rainStyles, 4));

    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uRainScale: { value: 1.0 },
        uLampX: { value: LAMP_X },
        uLampIntensity: { value: 1.0 },
        uArchX: { value: 1.8 },
        uArchLit: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute vec4 aStyle;
        uniform float uRainScale;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;

        void main() {
          vUv = uv;
          vAlpha = aStyle.w;

          float speedFactor = clamp(abs(uRainScale) * aStyle.x, 0.05, 1.45);
          float stretch = smoothstep(0.0, 0.9, speedFactor);
          float len = mix(0.036, aStyle.y, stretch);
          float width = aStyle.z * mix(1.8, 1.0, stretch);

          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 rainUp = normalize(vec3(0.14, 1.0, 0.0));
          vec3 worldPos = aOffset + camRight * (position.x * width) + rainUp * (position.y * len);
          vWorldPos = worldPos;

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uRainScale;
        uniform float uLampX;
        uniform float uLampIntensity;
        uniform float uArchX;
        uniform float uArchLit;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vAlpha;

        void main() {
          float radial = 1.0 - smoothstep(0.0, 0.5, abs(vUv.x - 0.5));
          radial = pow(radial, 1.55);

          // Leading droplet bead flips to top when rewinding upward
          float leadUv = uRainScale >= 0.0 ? vUv.y : (1.0 - vUv.y);
          float head = exp(-pow((leadUv - 0.13) / 0.10, 2.0));
          float tail = smoothstep(0.0, 0.12, leadUv) * pow(1.0 - leadUv, 2.1) * 0.58;
          float vShape = clamp(head * 1.15 + tail, 0.0, 1.0);

          float lampDist = length(vWorldPos.xy - vec2(uLampX, 2.8));
          float lampGlow = smoothstep(6.2, 0.8, lampDist) * uLampIntensity;

          float archDist = length(vWorldPos.xy - vec2(uArchX, 2.0));
          float archGlow = smoothstep(4.2, 0.6, archDist) * uArchLit;

          vec3 coolWater = vec3(0.45, 0.60, 0.86);
          vec3 warmGlint = vec3(1.0, 0.78, 0.44);
          vec3 col = mix(coolWater, warmGlint, clamp(lampGlow * 0.75 + archGlow * 0.6, 0.0, 1.0));
          col *= 0.85 + 0.55 * head + 0.45 * (lampGlow + archGlow);

          float alpha = radial * vShape * vAlpha;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    const rainMesh = new THREE.Mesh(rainGeo, this.rainMat);
    rainMesh.frustumCulled = false;
    this.rainGroup.add(rainMesh);

    const splashPlane = new THREE.PlaneGeometry(1, 1);
    splashPlane.rotateX(-Math.PI / 2);
    const splashGeo = new THREE.InstancedBufferGeometry();
    splashGeo.index = splashPlane.index;
    splashGeo.attributes.position = splashPlane.attributes.position;
    splashGeo.attributes.uv = splashPlane.attributes.uv;
    splashGeo.instanceCount = this.splashCount;

    this.splashOffsetAttr = new THREE.InstancedBufferAttribute(this.splashOffsets, 3);
    this.splashOffsetAttr.setUsage(THREE.DynamicDrawUsage);
    this.splashParamAttr = new THREE.InstancedBufferAttribute(this.splashParams, 4);
    this.splashParamAttr.setUsage(THREE.DynamicDrawUsage);
    splashGeo.setAttribute('aOffset', this.splashOffsetAttr);
    splashGeo.setAttribute('aSplash', this.splashParamAttr);

    this.splashMat = new THREE.ShaderMaterial({
      uniforms: {
        uLampX: { value: LAMP_X },
        uLampIntensity: { value: 1.0 },
        uArchX: { value: 1.8 },
        uArchLit: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute vec4 aSplash;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vPhase;
        varying float vAlpha;

        void main() {
          vUv = uv;
          vPhase = aSplash.x;
          vAlpha = aSplash.w;

          float radius = aSplash.z * (0.16 + 0.84 * vPhase);
          vec3 worldPos = aOffset + position * (radius * 2.0);
          vWorldPos = worldPos;
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uLampX;
        uniform float uLampIntensity;
        uniform float uArchX;
        uniform float uArchLit;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vPhase;
        varying float vAlpha;

        void main() {
          float dist = length(vUv - 0.5) * 2.0;
          float outerRing = exp(-pow((dist - 0.78) / 0.13, 2.0));
          float innerRing = exp(-pow((dist - 0.42) / 0.15, 2.0)) * max(0.0, 1.0 - vPhase * 1.9) * 0.55;
          float life = smoothstep(0.0, 0.1, vPhase) * pow(clamp(1.0 - vPhase, 0.0, 1.0), 1.25);

          float lampGlow = smoothstep(6.0, 0.8, abs(vWorldPos.x - uLampX)) * uLampIntensity;
          float archGlow = smoothstep(4.0, 0.6, abs(vWorldPos.x - uArchX)) * uArchLit;
          vec3 col = mix(vec3(0.45, 0.60, 0.84), vec3(1.0, 0.78, 0.45), clamp(lampGlow * 0.75 + archGlow * 0.6, 0.0, 1.0));

          float alpha = (outerRing + innerRing) * life * vAlpha;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    const splashMesh = new THREE.Mesh(splashGeo, this.splashMat);
    splashMesh.frustumCulled = false;
    this.rainGroup.add(splashMesh);
  }

  public updateRain(rainTime: number, rainScale: number): void {
    this.rainMat.uniforms.uRainScale.value = rainScale;
    const baseFallSpeed = 8.8;

    for (let i = 0; i < this.rainCount; i++) {
      const idx3 = i * 3;
      const speedMult = this.rainStyles[i * 4];
      const dy = rainTime * baseFallSpeed * speedMult;
      const dx = -dy * 0.14;

      const wrappedX = (((this.rainBaseOffsets[idx3] + 2 + dx) % 34) + 34) % 34 - 2;
      const wrappedY = (((this.rainBaseOffsets[idx3 + 1] - dy) % 9.5) + 9.5) % 9.5;

      this.rainOffsets[idx3] = wrappedX;
      this.rainOffsets[idx3 + 1] = wrappedY;
    }
    this.rainOffsetAttr.needsUpdate = true;

    for (let i = 0; i < this.splashCount; i++) {
      const idx4 = i * 4;
      const rawPhase = this.splashBasePhases[i] + rainTime * this.splashParams[idx4 + 1] * 0.72;
      const cycle = Math.floor(rawPhase);
      this.splashParams[idx4] = rawPhase - cycle;

      const seed = i * 31 + cycle;
      const idx3 = i * 3;
      this.splashOffsets[idx3] = 0.5 + seededRandom(seed) * 27.0;
      this.splashOffsets[idx3 + 2] = -1.4 + seededRandom(seed + 7) * 3.4;
    }
    this.splashParamAttr.needsUpdate = true;
    this.splashOffsetAttr.needsUpdate = true;
  }

  public applySnapshot(
    snap: TimelineSnapshot,
    playerX: number,
    playerWalkCycle: number,
    playerStride: number,
    playerFacing: number,
    showDetective: boolean,
    punchLunge: number,
    elapsedSec: number,
    detectiveAction: DetectiveAction,
    detectiveActionTimer: number
  ): void {
    // Backdrop & projected floor brightness reflects the faulty vs. steady street lamp
    this.backdropUniforms.uEmissiveScale.value = lerp(0.66, 0.90, snap.lampIntensity);
    this.backdropUniforms.uLampIntensity.value = snap.lampIntensity;
    this.groundUniforms.uEmissiveScale.value = lerp(0.64, 0.88, snap.lampIntensity);
    this.groundUniforms.uLampIntensity.value = snap.lampIntensity;

    // Warm archway ambient bounce
    this.archLight.intensity = 22;

    // Rain & puddle specular glints respond to streetlamp & archway light
    this.rainMat.uniforms.uLampIntensity.value = snap.lampIntensity;
    this.rainMat.uniforms.uArchLit.value = 1.0;
    this.splashMat.uniforms.uLampIntensity.value = snap.lampIntensity;
    this.splashMat.uniforms.uArchLit.value = 1.0;

    // Fuse Box status LED + crackling electrical spark arcs
    if (snap.fuseTripped) {
      this.fuseLedMat.color.setHex(0xf24e4e);
      this.fuseLedMat.emissive.setHex(0xe82e2e);
    } else {
      this.fuseLedMat.color.setHex(0x55f092);
      this.fuseLedMat.emissive.setHex(0x42e07c);
    }
    this.fuseSparkMat.opacity = snap.fuseSpark * 0.9;
    this.fuseSparkCore.scale.setScalar(0.65 + snap.fuseSpark * 0.9);
    this.fuseSparkLight.intensity = snap.fuseSpark * 26;
    for (let i = 0; i < this.fuseArcLines.length; i++) {
      const arc = this.fuseArcLines[i];
      const showArc = snap.fuseSpark > 0.12 && ((Math.floor(snap.t * 42) + i) % 2 === 0);
      arc.visible = showArc;
      if (showArc) {
        (arc.material as THREE.LineBasicMaterial).opacity = snap.fuseSpark;
        arc.rotation.z = Math.sin(snap.t * 45 + i * 2.1) * 0.5;
      }
    }

    // Theatre Door & Interior Spill Light
    this.doorPivot.rotation.y = -snap.doorAngle;
    this.doorWedge.visible = false;
    this.doorWallGroup.position.x =
      DOOR_X + (snap.doorShake > 0 ? Math.sin(snap.t * 95) * 0.03 * snap.doorShake : 0);
    const openFrac = Math.min(1, snap.doorAngle / 0.8);
    this.doorSpillLight.intensity = lerp(3.0, 40.0, openFrac);
    this.doorWarmLight.intensity = lerp(4.5, 11.0, openFrac);
    this.doorGroundGlowMat.opacity = lerp(0.52, 0.82, openFrac);

    // Street Lamp (inverse-square physically-based lights + volumetric beam + ground reflection)
    this.streetSpotLight.intensity = snap.lampIntensity * 240;
    this.streetFillLight.intensity = snap.lampIntensity * 32;
    this.streetBounceLight.intensity = snap.lampIntensity * 16;
    this.lampBulbMat.emissiveIntensity = snap.lampIntensity * 3.2;
    this.lampConeMat.uniforms.uIntensity.value = snap.lampIntensity;
    this.puddleMat.emissiveIntensity = lerp(0.14, 0.72, snap.lampIntensity);
    this.puddleGlintMat.opacity = snap.lampIntensity * 0.24;

    // Family (Man + Woman + Child from sheet_1x & death_sheet)
    this.coupleMan.root.visible = snap.couple.visible;
    this.coupleWoman.root.visible = snap.couple.visible;
    this.coupleChild.root.visible = snap.couple.visible;
    if (snap.couple.visible) {
      const savedByShot = detectiveAction === 'shoot';
      const coupleIsDead = !savedByShot && !snap.lampRestored && snap.t >= T_SHOT;
      const isMoving = snap.t >= T_COUPLE_EXIT_START && (snap.lampRestored || snap.t < 11.2);
      const isStartled = !coupleIsDead && (savedByShot || (!snap.lampRestored && snap.t >= 11.2 && snap.t < T_SHOT));
      // Keep the family evenly spaced after exiting the door so all three are clearly visible in both CCTV and side views
      const exitSpread = smoothstep(T_COUPLE_EXIT_START, 5.5, snap.t);
      const manLagX = 0.3 + 0.42 * exitSpread;
      const womanLeadX = 0.15 + 0.09 * exitSpread;
      const childOffsetX = (womanLeadX - manLagX) * 0.5;
      const manOffsetZ = lerp(-0.12, -0.1, exitSpread);
      const womanOffsetZ = lerp(0.18, 0.16, exitSpread);
      const childOffsetZ = lerp(0.24, 0.03, exitSpread);

      if (coupleIsDead && this.coupleMan.death && this.coupleWoman.death) {
        const dtShot = snap.t - T_SHOT;
        const df = dtShot < 0.12 ? 0 : dtShot < 0.3 ? 1 : dtShot < 0.55 ? 2 : dtShot < 0.8 ? 3 : 4;
        const fallShift = Math.min(1, dtShot / 0.8) * 0.45;
        this.coupleMan.root.position.set(
          snap.couple.x - (manLagX + 0.02) - fallShift,
          0,
          snap.couple.z + manOffsetZ
        );
        this.coupleWoman.root.position.set(
          snap.couple.x + (womanLeadX + 0.03) - fallShift * 0.85,
          0,
          snap.couple.z + womanOffsetZ
        );
        this.coupleChild.root.position.set(
          snap.couple.x + childOffsetX,
          0,
          snap.couple.z + lerp(childOffsetZ, 0.18, smoothstep(0, 0.85, dtShot))
        );
        setSpriteFrame(this.coupleMan, this.coupleMan.death, 0, df, snap.couple.facing);
        setSpriteFrame(this.coupleWoman, this.coupleWoman.death, 1, df, snap.couple.facing);
        if (dtShot < 0.85) {
          setSpriteFrame(this.coupleChild, this.coupleChild.primary, 13, Math.floor(Math.abs(snap.t) * 6) % 4, -1);
        } else if (dtShot < 1.25) {
          setSpriteFrame(this.coupleChild, this.coupleChild.primary, 14, 0, -1);
        } else {
          setSpriteFrame(
            this.coupleChild,
            this.coupleChild.primary,
            14,
            1 + (Math.floor(Math.abs(snap.t) * 6) % 4),
            -1
          );
        }
        const shadowScaleX = df >= 3 ? 1.85 : 1.0;
        this.coupleMan.contactShadow.scale.set(shadowScaleX, 1, 1);
        this.coupleWoman.contactShadow.scale.set(shadowScaleX, 1, 1);
      } else {
        this.coupleMan.root.position.set(snap.couple.x - manLagX, 0, snap.couple.z + manOffsetZ);
        this.coupleWoman.root.position.set(snap.couple.x + womanLeadX, 0, snap.couple.z + womanOffsetZ);
        this.coupleChild.root.position.set(snap.couple.x + childOffsetX, 0, snap.couple.z + childOffsetZ);
        this.coupleMan.contactShadow.scale.set(1, 1, 1);
        this.coupleWoman.contactShadow.scale.set(1, 1, 1);

        if (isMoving) {
          const mf = Math.floor(Math.abs(snap.couple.walkCycle) * 1.5) % 8;
          const wf = Math.floor(Math.abs(snap.couple.walkCycle + 0.4) * 1.5) % 8;
          const cf = Math.floor(Math.abs(snap.couple.walkCycle + 0.2) * 1.5) % 8;
          setSpriteFrame(this.coupleMan, this.coupleMan.primary, 1, mf, snap.couple.facing);
          setSpriteFrame(this.coupleWoman, this.coupleWoman.primary, 4, wf, snap.couple.facing);
          setSpriteFrame(this.coupleChild, this.coupleChild.primary, 12, cf, snap.couple.facing);
        } else if (isStartled) {
          const sf = Math.floor(snap.t * 4) % 2;
          setSpriteFrame(this.coupleMan, this.coupleMan.primary, 2, sf, snap.couple.facing);
          setSpriteFrame(this.coupleWoman, this.coupleWoman.primary, 5, sf, snap.couple.facing);
          setSpriteFrame(this.coupleChild, this.coupleChild.primary, 13, sf, snap.couple.facing);
        } else {
          const idf = Math.floor(snap.t * 3) % 4;
          setSpriteFrame(this.coupleMan, this.coupleMan.primary, 0, idf, snap.couple.facing);
          setSpriteFrame(this.coupleWoman, this.coupleWoman.primary, 3, idf, snap.couple.facing);
          setSpriteFrame(this.coupleChild, this.coupleChild.primary, 11, idf % 2, snap.couple.facing);
        }
      }
    }

    // Murderer (thief_sheet: 0=idle,1=walk,2=sneak,3=run,4=aim,5=fire,6=knocked_out,7=crouch,8=dying)
    this.murderer.root.visible = snap.murderer.visible;
    if (snap.murderer.visible) {
      this.murderer.root.position.set(snap.murderer.x, 0, snap.murderer.z);
      const lurking = snap.t < 9.2;
      this.murderer.mat.emissiveIntensity = lurking ? 0.08 : 0.24;
      let mRow = 0;
      let mFrame = Math.floor(snap.t * 4) % 4;
      if (detectiveAction === 'shoot') {
        if (detectiveActionTimer < 0.28) {
          mRow = 4;
          mFrame = 0;
        } else {
          mRow = 8;
          const dtDie = detectiveActionTimer - 0.28;
          mFrame = dtDie < 0.14 ? 0 : dtDie < 0.30 ? 1 : dtDie < 0.50 ? 2 : dtDie < 0.72 ? 3 : 4;
        }
      } else if (snap.murderer.crouching) {
        mRow = 7;
        mFrame = Math.floor(Math.abs(snap.t) * 2.5) % 2;
      } else if (snap.murderer.aimAmount > 0.2 && snap.t < T_SHOT) {
        mRow = 4;
        mFrame = 0;
      } else if (!snap.lampRestored && snap.t >= T_SHOT && snap.t < T_SHOT + 0.35) {
        mRow = 5;
        mFrame = Math.min(2, Math.floor((snap.t - T_SHOT) * 12));
      } else if (snap.murderer.walkCycle > 0) {
        if (!snap.lampRestored && snap.t >= 9.2 && snap.t < 11.15) {
          mRow = 3;
          mFrame = Math.floor(Math.abs(snap.t) * 12) % 6;
        } else if (snap.t < 7.6) {
          mRow = 2;
          mFrame = Math.floor(Math.abs(snap.t) * 4.5) % 8;
        } else {
          mRow = 1;
          mFrame = Math.floor(Math.abs(snap.t) * 8) % 8;
        }
      }
      setSpriteFrame(this.murderer, this.murderer.primary, mRow, mFrame, snap.murderer.facing);
      this.murderer.contactShadow.scale.set(
        (mRow === 8 && mFrame >= 3) || (mRow === 6 && mFrame >= 2) ? 1.85 : 1,
        1,
        1
      );

      if (
        detectiveAction === 'shoot' &&
        detectiveActionTimer >= 0.26 &&
        detectiveActionTimer <= 0.42
      ) {
        const detFlash = 1 - (detectiveActionTimer - 0.26) / 0.16;
        this.muzzleLight.intensity = detFlash * 18;
        this.muzzleLight.position.set(playerX + 0.75 * playerFacing, 1.38, 0.58);
      } else {
        this.muzzleLight.intensity = snap.murderer.muzzleFlash * 18;
        this.muzzleLight.position.set(snap.murderer.x - 0.8, 1.35, snap.murderer.z);
      }
    } else {
      this.muzzleLight.intensity = 0;
    }

    // Pearls
    for (let i = 0; i < this.pearlMeshes.length; i++) {
      const st = snap.pearls[i];
      const mesh = this.pearlMeshes[i];
      mesh.visible = st.visible;
      if (st.visible) {
        mesh.position.set(st.x, st.y, st.z);
      }
    }

    // Detective (detective_sheet: 0=idle,1=walk,2=run,3=punch,4=pickup,5=carry,6=arm_up,7=crouch,8=hit,9=aim_gun,10=shoot_gun)
    this.detective.root.visible = showDetective;
    if (showDetective) {
      this.detective.root.position.set(playerX, 0, 0.55);

      let dRow = 0;
      let dFrame = Math.floor(elapsedSec * 4) % 4;
      if (detectiveAction === 'shoot') {
        if (detectiveActionTimer < 0.26) {
          dRow = 9;
          dFrame = 0;
        } else if (detectiveActionTimer < 0.62) {
          dRow = 10;
          dFrame = Math.min(2, Math.floor((detectiveActionTimer - 0.26) * 9));
        } else {
          dRow = 9;
          dFrame = 0;
        }
      } else if (detectiveAction === 'crouch_inspect') {
        dRow = 7;
        dFrame = Math.floor(elapsedSec * 3) % 2;
      } else if (playerStride > 1.35 || punchLunge > 1.35) {
        dRow = 2;
        dFrame = Math.floor(Math.abs(playerWalkCycle) * 1.4) % 6;
      } else if (playerStride > 0.15) {
        dRow = 1;
        dFrame = Math.floor(Math.abs(playerWalkCycle) * 1.15) % 8;
      }
      setSpriteFrame(this.detective, this.detective.primary, dRow, dFrame, playerFacing);
    }
  }

  public updateCamera(
    cameraModeBlend: number,
    playerX: number,
    shakeAmount: number,
    t: number
  ): void {
    const cctvPos = new THREE.Vector3(23.8, 5.4, 8.8);
    const cctvLook = new THREE.Vector3(15.2, 1.35, -1.2);

    const clampedFocusX = Math.max(4.8, Math.min(23.5, playerX + 2.1));
    const sidePos = new THREE.Vector3(clampedFocusX, 1.95, 10.5);
    const sideLook = new THREE.Vector3(clampedFocusX, 1.45, -2.2);

    this.camera.position.lerpVectors(cctvPos, sidePos, cameraModeBlend);
    const lookTarget = new THREE.Vector3().lerpVectors(cctvLook, sideLook, cameraModeBlend);

    if (shakeAmount > 0.001) {
      this.camera.position.x += Math.sin(t * 95) * 0.12 * shakeAmount;
      this.camera.position.y += Math.cos(t * 110) * 0.09 * shakeAmount;
    }

    this.camera.lookAt(lookTarget);
  }

  public projectToScreen(wx: number, wy: number, wz: number): { x: number; y: number } {
    const v = new THREE.Vector3(wx, wy, wz);
    v.project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  public render(
    elapsedSec: number,
    rewindMix: number,
    cctvMix: number,
    corruptAmount: number
  ): void {
    this.postPass.uniforms.uTime.value = elapsedSec;
    this.postPass.uniforms.uRewindMix.value = rewindMix;
    this.postPass.uniforms.uCctvMix.value = cctvMix;
    this.postPass.uniforms.uCorruptAmount.value = corruptAmount;
    this.composer.render();
  }

  public resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }
}
