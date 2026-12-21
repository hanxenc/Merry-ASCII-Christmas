import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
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
  // Thickened with an outline: with no glow, thin strokes on black look dim.
  g.strokeStyle = '#fff';
  g.lineWidth = size * 0.06;
  [...chars].forEach((ch, i) => {
    g.fillText(ch, size * (i + 0.5), size * 0.55);
    g.strokeText(ch, size * (i + 0.5), size * 0.55);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

const fullScreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

/**
 * Turns the scene into coloured characters: one glyph per cell, picked by brightness. Only as much is drawn
 * as the characters use: the scene at 3x3 points per cell, then one colour per cell, then the glyphs on screen.
 */
export class AsciiEffect {
  private scenePicture = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private cellColours = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  private cellQuad: FullScreenQuad;
  /** Draws the glyphs: add it to the composer. */
  readonly pass: ShaderPass;

  constructor() {
    this.cellQuad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.scenePicture.texture }, cells: { value: new THREE.Vector2(1, 1) } },
      vertexShader: fullScreenVertex,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform vec2 cells;
        void main() {
          vec2 cell = floor(gl_FragCoord.xy);
          // 3x3 taps per cell, leaning towards the brightest, so lights smaller than a cell still show.
          vec3 sum = vec3(0.0), peak = vec3(0.0);
          float peakLum = -1.0;
          for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
            vec3 c = texture2D(tScene, (cell + (vec2(x, y) + 0.5) / 3.0) / cells).rgb;
            sum += c;
            float l = dot(c, vec3(0.299, 0.587, 0.114));
            if (l > peakLum) { peakLum = l; peak = c; }
          }
          gl_FragColor = vec4(mix(sum / 9.0, peak, 0.6), 1.0);
        }`,
    }));

    // 'none': the pass reads the cell colours, not the previous pass's output.
    this.pass = new ShaderPass({
      uniforms: {
        tCells: { value: null },
        tGlyphs: { value: glyphAtlas(GLYPHS) },
        glyphCount: { value: GLYPHS.length },
        cells: { value: new THREE.Vector2(1, 1) },
        cellsSize: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: fullScreenVertex,
      fragmentShader: /* glsl */ `
        uniform sampler2D tCells;
        uniform sampler2D tGlyphs;
        uniform float glyphCount;
        uniform vec2 cells;
        uniform vec2 cellsSize;
        varying vec2 vUv;
        void main() {
          vec2 cell = floor(vUv * cells);
          vec3 col = texture2D(tCells, (cell + 0.5) / cellsSize).rgb;
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          float idx = floor(clamp(pow(lum, 0.5) * 1.35, 0.0, 0.999) * glyphCount);
          vec2 local = fract(vUv * cells);
          float mask = texture2D(tGlyphs, vec2((idx + local.x) / glyphCount, local.y)).r;
          vec3 tint = col / max(max(col.r, max(col.g, col.b)), 1e-3);
          gl_FragColor = vec4(mix(col, tint, 0.85) * mask * (0.7 + lum) * 1.3, 1.0);
        }`,
    }, 'none');
    // Set after creating the pass: it copies its uniforms, and three.js won't copy a render target's texture.
    this.pass.uniforms.tCells.value = this.cellColours.texture;
  }

  /** Width and height in device pixels. Returns the scene picture's height, in pixels. */
  setSize(width: number, height: number, cellSize: number): number {
    const cells = new THREE.Vector2(width / cellSize, height / cellSize);
    this.scenePicture.setSize(Math.ceil(cells.x * 3), Math.ceil(cells.y * 3));
    this.cellColours.setSize(Math.ceil(cells.x), Math.ceil(cells.y));
    (this.cellQuad.material as THREE.ShaderMaterial).uniforms.cells.value.copy(cells);
    this.pass.uniforms.cells.value.copy(cells);
    this.pass.uniforms.cellsSize.value.set(this.cellColours.width, this.cellColours.height);
    return this.scenePicture.height;
  }

  /** Draws the scene and works out each cell's colour. Run before the composer. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    renderer.setRenderTarget(this.scenePicture);
    renderer.render(scene, camera);
    renderer.setRenderTarget(this.cellColours);
    this.cellQuad.render(renderer);
    renderer.setRenderTarget(null);
  }
}
