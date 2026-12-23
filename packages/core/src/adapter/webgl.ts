import { fail } from '../diagnostics/errors.js';
import type { SceneNode } from '../scene/types.js';
import { createBrowserAdapter, paint, type Batch } from './canvas-adapter.js';

const vertex = `#version 300 es
layout(location=0)in vec3 a;layout(location=1)in vec4 b;uniform vec2 v;uniform float d;out vec4 c;out float r;void main(){r=a.z*d;gl_PointSize=2.*(r+1.);vec2 p=a.xy*d/v;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);c=b;}`;
const fragment = `#version 300 es
precision highp float;in vec4 c;in float r;out vec4 o;void main(){float a=clamp(r+.5-length(gl_PointCoord-.5)*2.*(r+1.),0.,1.)*c.a;if(a<=0.)discard;o=vec4(c.rgb*a,a);}`;

const die = (m: string): never => fail('unsupported', m, 'init.renderer');

export function createWebGLAdapter() {
  return createBrowserAdapter({}, (doc) => {
    const element = doc.createElement('canvas');
    const ctx = element.getContext('2d') ?? die('Canvas compositor unavailable');
    const surface = doc.createElement('canvas');
    const gl =
      surface.getContext('webgl2', { antialias: false, depth: false }) ??
      die('WebGL 2 unavailable');
    const program = gl.createProgram() ?? die('Could not create WebGL program');
    const buffer = gl.createBuffer() ?? die('Could not create WebGL buffer');
    const attach = (k: number, src: string) => {
      const sh = gl.createShader(k) ?? die('Could not create shader');
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
        die(gl.getShaderInfoLog(sh) ?? 'Shader failed');
      gl.attachShader(program, sh);
      gl.deleteShader(sh);
    };
    attach(gl.VERTEX_SHADER, vertex);
    attach(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      die(gl.getProgramInfoLog(program) ?? 'Link failed');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 12);
    gl.enableVertexAttribArray(1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const cache = new Map<string, Uint8ClampedArray>();
    const pixel = doc.createElement('canvas');
    pixel.width = pixel.height = 1;
    const sampler =
      pixel.getContext('2d', { willReadFrequently: true }) ?? die('Color sampler unavailable');
    const uV = gl.getUniformLocation(program, 'v'),
      uD = gl.getUniformLocation(program, 'd'),
      maxD = (gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array)[1]!,
      paths = new WeakMap<SceneNode, Path2D>();
    let raw = new ArrayBuffer(0),
      f32 = new Float32Array(raw),
      u32 = new Uint32Array(raw),
      gpuBytes = 0,
      seen: Uint32Array | undefined,
      seenStep = 0,
      seenW = 0,
      seenH = 0,
      invStep = 1,
      stamp = 0,
      scale = 1;
    const batch: Batch = (target, children, start, alpha) => {
      const len = children.length,
        need = (len - start) * 16;
      if (raw.byteLength < need) {
        raw = new ArrayBuffer(need);
        f32 = new Float32Array(raw);
        u32 = new Uint32Array(raw);
      }
      const w = surface.width,
        h = surface.height,
        dedup = len - start >= 1024;
      let used = 0,
        end = start,
        lastFill = '',
        lastOp = -1,
        lastRgba: Uint8ClampedArray | undefined,
        packed = 0,
        lastA = 0,
        opPacked = -1,
        opR = -1;
      for (; end < len; end++) {
        const n = children[end]!;
        if (
          n.kind !== 'circle' ||
          (n.shape && n.shape !== 'circle') ||
          n.style?.stroke !== undefined ||
          !n.style?.fill
        )
          break;
        const { r, cx, cy } = n;
        if (r * scale * 2 + 2 > maxD || cx < 0 || cy < 0 || cx * scale > w || cy * scale > h) break;
        const fill = n.style.fill,
          op = alpha * (n.style.opacity ?? 1);
        if (fill !== lastFill || op !== lastOp) {
          let rgba = fill === lastFill ? lastRgba : cache.get(fill);
          if (!rgba) {
            sampler.clearRect(0, 0, 1, 1);
            sampler.fillStyle = fill;
            sampler.fillRect(0, 0, 1, 1);
            rgba = sampler.getImageData(0, 0, 1, 1).data;
            if (cache.size >= 512) cache.clear();
            cache.set(fill, rgba);
          }
          lastFill = fill;
          lastOp = op;
          lastRgba = rgba;
          lastA = Math.min(255, Math.max(0, (op * rgba[3]! + 0.5) | 0));
          packed = (rgba[0]! | (rgba[1]! << 8) | (rgba[2]! << 16) | (lastA << 24)) >>> 0;
        }
        if (dedup && lastA === 255) {
          const step = Math.max(1, (r * scale * 0.5) | 0);
          if (step !== seenStep || !seen) {
            seenStep = step;
            seenW = Math.ceil(w / step);
            seenH = Math.ceil(h / step);
            invStep = scale / step;
            seen = new Uint32Array(seenW * seenH);
            stamp = 0;
            opPacked = -1;
          }
          if (packed !== opPacked || r !== opR) {
            if (++stamp === 0xffffffff) {
              seen.fill(0);
              stamp = 1;
            }
            opPacked = packed;
            opR = r;
          }
          const cell =
            Math.min(seenH - 1, (cy * invStep) | 0) * seenW +
            Math.min(seenW - 1, (cx * invStep) | 0);
          if (seen[cell] === stamp) continue;
          seen[cell] = stamp;
        } else if (dedup) opPacked = -1;
        f32[used] = cx;
        f32[used + 1] = cy;
        f32[used + 2] = r;
        u32[used + 3] = packed;
        used += 4;
      }
      if (used) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (raw.byteLength > gpuBytes)
          gl.bufferData(gl.ARRAY_BUFFER, (gpuBytes = raw.byteLength), gl.DYNAMIC_DRAW);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, f32.subarray(0, used));
        gl.drawArrays(gl.POINTS, 0, used >> 2);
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
        seen = undefined;
        seenStep = seenW = seenH = 0;
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
          die('WebGL surface exceeds device limits');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        gl.viewport(0, 0, width, height);
        gl.uniform2f(uV, width, height);
        gl.uniform1f(uD, dpr);
      },
      draw(scene) {
        if (gl.isContextLost()) die('WebGL context lost');
        paint(ctx, scene, (d) => new Path2D(d), paths, batch);
      },
      dispose() {
        seen = undefined;
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  });
}
