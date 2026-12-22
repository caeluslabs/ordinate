import { fail } from '../diagnostics/errors.js';
import type { SceneNode } from '../scene/types.js';
import { createBrowserAdapter, paint, type Batch } from './canvas-adapter.js';

const vertex = `#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in vec4 tint;
uniform vec2 viewport;
uniform float dpr;

out vec4 color;
out float radius;
void main(){
  radius=point.z*dpr;
  gl_PointSize=2.*(radius+1.);
  vec2 p=point.xy*dpr/viewport;
  gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
  color=tint;
}`;
const fragment = `#version 300 es
precision highp float;

in vec4 color;
in float radius;
out vec4 pixel;
void main(){
 float a=clamp(radius+.5-length(gl_PointCoord-.5)*2.*(radius+1.),0.,1.)*color.a;
 pixel=vec4(color.rgb*a,a);
}`;

function unsupported(message: string): never {
  fail('unsupported', message, 'init.renderer');
}

// Hybrid renderer. Submit contiguous solid disk runs as point sprites. Canvas
// composes each transparent batch in paint order under the active group clip,
// and handles text, vector paths, outlines, and raster downloads.
export function createWebGLAdapter() {
  return createBrowserAdapter({}, (doc) => {
    const element = doc.createElement('canvas');
    const ctx = element.getContext('2d') ?? unsupported('Canvas compositor unavailable');
    const surface = doc.createElement('canvas');
    const gl =
      surface.getContext('webgl2', { antialias: false, depth: false }) ??
      unsupported('WebGL 2 unavailable');
    const program = gl.createProgram() ?? unsupported('Could not create WebGL program');
    const buffer = gl.createBuffer() ?? unsupported('Could not create WebGL buffer');
    function attach(kind: number, source: string) {
      const shader = gl.createShader(kind) ?? unsupported('Could not create shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        unsupported(gl.getShaderInfoLog(shader) ?? 'Shader compilation failed');
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, vertex);
    attach(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      unsupported(gl.getProgramInfoLog(program) ?? 'WebGL link failed');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const index of [0, 1]) {
      gl.vertexAttribPointer(index, index === 0 ? 3 : 4, gl.FLOAT, false, 28, index * 12);
      gl.enableVertexAttribArray(index);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const cache = new Map<string, Uint8ClampedArray>();
    const pixel = doc.createElement('canvas');
    pixel.width = pixel.height = 1;
    const sampler =
      pixel.getContext('2d', { willReadFrequently: true }) ??
      unsupported('Color sampler unavailable');
    let coords = new Float32Array(0);
    const maxDiameter = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1]!;
    let scale = 1;
    const paths = new WeakMap<SceneNode, Path2D>();
    const batch: Batch = (target, children, start, alpha) => {
      if (coords.length < children.length * 7) coords = new Float32Array(children.length * 7);
      let used = 0,
        end = start;
      for (; end < children.length; end++) {
        const node = children[end]!;
        if (
          node.kind !== 'circle' ||
          (node.shape && node.shape !== 'circle') ||
          node.style?.stroke !== undefined ||
          !node.style?.fill
        )
          break;
        // The compositor owns oversized and boundary-crossing marks. WebGL
        // clips point centers before rasterization, losing partial disks.
        if (
          node.r * scale * 2 + 2 > maxDiameter ||
          node.cx < 0 ||
          node.cy < 0 ||
          node.cx * scale > surface.width ||
          node.cy * scale > surface.height
        )
          break;
        const fill = node.style.fill;
        let rgba = cache.get(fill);
        if (!rgba) {
          sampler.clearRect(0, 0, 1, 1);
          sampler.fillStyle = fill;
          sampler.fillRect(0, 0, 1, 1);
          rgba = sampler.getImageData(0, 0, 1, 1).data;
          if (cache.size >= 512) cache.clear();
          cache.set(fill, rgba);
        }
        coords[used++] = node.cx;
        coords[used++] = node.cy;
        coords[used++] = node.r;
        coords[used++] = rgba[0]! / 255;
        coords[used++] = rgba[1]! / 255;
        coords[used++] = rgba[2]! / 255;
        coords[used++] = (alpha * (node.style.opacity ?? 1) * rgba[3]!) / 255;
      }
      if (used) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STREAM_DRAW, 0, used);
        gl.drawArrays(gl.POINTS, 0, end - start);
        target.save();
        target.resetTransform();
        target.globalAlpha = 1;
        target.drawImage(surface, 0, 0);
        target.restore();
      }
      return end;
    };
    return {
      element,
      resize(w, h, dpr) {
        scale = dpr;
        const width = Math.max(1, Math.round(w * dpr)),
          height = Math.max(1, Math.round(h * dpr));
        element.width = surface.width = width;
        element.height = surface.height = height;
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
          unsupported('WebGL surface exceeds device limits');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        gl.viewport(0, 0, width, height);
        gl.uniform2f(gl.getUniformLocation(program, 'viewport'), width, height);
        gl.uniform1f(gl.getUniformLocation(program, 'dpr'), dpr);
      },
      draw(scene) {
        if (gl.isContextLost()) unsupported('WebGL context lost');
        paint(ctx, scene, (d) => new Path2D(d), paths, batch);
      },
      dispose() {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  });
}
