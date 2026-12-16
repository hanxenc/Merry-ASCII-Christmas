import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

const GLYPHS = ' .:+*o#%@';

function glyphAtlas(chars: string, size = 64): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = size * chars.length;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fff';
  g.font = `bold ${size * 0.9}px ui-monospace, Menlo, Consolas, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  [...chars].forEach((ch, i) => g.fillText(ch, size * (i + 0.5), size * 0.55));
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** Turns the rendered scene into coloured characters: one glyph per cell, picked by brightness. */
export function createAsciiPass(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      tGlyphs: { value: glyphAtlas(GLYPHS) },
      glyphCount: { value: GLYPHS.length },
      resolution: { value: new THREE.Vector2(1, 1) },
      cellSize: { value: 8 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tGlyphs;
      uniform float glyphCount;
      uniform vec2 resolution;
      uniform float cellSize;
      varying vec2 vUv;
      void main() {
        vec2 cells = resolution / cellSize;
        vec2 cell = floor(vUv * cells);
        // 3x3 taps per cell, leaning towards the brightest, so lights smaller than a cell still show.
        vec3 sum = vec3(0.0), peak = vec3(0.0);
        float peakLum = -1.0;
        for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
          vec3 c = texture2D(tDiffuse, (cell + (vec2(x, y) + 0.5) / 3.0) / cells).rgb;
          sum += c;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          if (l > peakLum) { peakLum = l; peak = c; }
        }
        vec3 col = mix(sum / 9.0, peak, 0.6);
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        float idx = floor(clamp(pow(lum, 0.5) * 1.35, 0.0, 0.999) * glyphCount);
        vec2 local = fract(vUv * cells);
        float mask = texture2D(tGlyphs, vec2((idx + local.x) / glyphCount, local.y)).r;
        vec3 tint = col / max(max(col.r, max(col.g, col.b)), 1e-3);
        gl_FragColor = vec4(mix(col, tint, 0.55) * mask * (0.7 + lum), 1.0);
      }`,
  });
}
