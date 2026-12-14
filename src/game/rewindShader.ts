export const RewindPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRewindMix: { value: 0 },
    uCctvMix: { value: 0 },
    uCorruptAmount: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uRewindMix;
    uniform float uCctvMix;
    uniform float uCorruptAmount;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 uv = vUv;

      // Strong horizontal tearing during Tape Corrupted state
      if (uCorruptAmount > 0.001) {
        float rowNoise = hash(vec2(floor(uv.y * 42.0), floor(uTime * 40.0)));
        uv.x += (rowNoise - 0.5) * 0.14 * uCorruptAmount;
      }

      vec4 base = texture2D(tDiffuse, clamp(uv, 0.001, 0.999));
      vec3 color = base.rgb;

      // Luminance for subtle CCTV monitor grading
      float luma = dot(color, vec3(0.299, 0.587, 0.114));

      // Subtle CCTV monitor tint during intro/ending camera feeds (no static)
      if (uCctvMix > 0.001) {
        vec3 cctvColor = mix(color, vec3(luma * 0.88, luma * 1.0, luma * 0.95), 0.42);
        float cctvScan = 0.96 + 0.04 * sin(uv.y * 540.0);
        cctvColor *= cctvScan;
        color = mix(color, cctvColor, uCctvMix);
      }

      // Static snow burst on tape corruption (punching murderer)
      if (uCorruptAmount > 0.001) {
        float staticNoise = hash(uv * 640.0 + fract(uTime * 97.0) * 100.0);
        color = mix(color, vec3(staticNoise), uCorruptAmount * 0.88);
      }

      // Soft cinematic vignette
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * (0.18 + 0.22 * uCctvMix);
      color *= clamp(vig, 0.45, 1.0);

      // Keep uRewindMix referenced so shader uniform remains valid
      color += vec3(0.0) * uRewindMix;

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};
