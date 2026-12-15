const VERTEX = `#version 300 es
in vec3 position;
in vec4 pigment;
in float grain;
uniform mat4 rotation;
uniform vec2 canvasExtent;
uniform float radius;
uniform float pixelRatio;
out vec4 ink;
void main(){
  vec3 p = (rotation*vec4(position,1.)).xyz;
  float perspective = 1./(1.-p.z*.105);
  gl_Position=vec4(2.*p.xy*radius*perspective/canvasExtent,0.,1.);
  gl_PointSize=max(1.05,pixelRatio*grain*radius*.014*perspective);
  ink=vec4(pigment.rgb,pigment.a*(.88+.12*clamp(p.z,0.,1.)));
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 ink;
out vec4 frag;
void main(){
  vec2 at=2.*gl_PointCoord-1.;
  float r=dot(at,at);
  if(r>=1.) discard;
  float a=ink.a*(1.-smoothstep(.07,1.,r));
  frag=vec4(ink.rgb*a,a);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}
function webgl(canvas, gl) {
  const program = gl.createProgram(),
    shaders = [];
  try {
    shaders.push(compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
  const buffer = gl.createBuffer();
  const uniforms = Object.fromEntries(
    ['rotation', 'canvasExtent', 'radius', 'pixelRatio'].map((key) => [key, gl.getUniformLocation(program, key)]),
  );
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [name, size, offset] of [
    ['position', 3, 0],
    ['pigment', 4, 12],
    ['grain', 1, 28],
  ]) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 32, offset);
  }
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  return {
    kind: 'webgl2',
    idleInterval: /swiftshader|llvmpipe|software/i.test(
      gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    )
      ? 260
      : 125,
    upload(data) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.values, gl.STATIC_DRAW);
    },
    draw(camera, data, dpr) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uniforms.canvasExtent, camera.width, camera.height);
      gl.uniform1f(uniforms.radius, camera.radius);
      gl.uniform1f(uniforms.pixelRatio, dpr);
      gl.uniformMatrix4fv(uniforms.rotation, false, camera.matrix.elements);
      for (const tile of data.ranges) gl.drawArrays(gl.POINTS, tile.start, tile.count);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

// Project the identical sorted grains when WebGL is unavailable. This renderer
// draws into premultiplied memory once per demanded view, preserving the
// transparent paper and avoiding hundreds of thousands of Canvas state changes.
function raster(canvas) {
  const ctx = canvas.getContext('2d');
  let pixels = null;
  return {
    kind: 'raster',
    upload() {},
    draw(camera, data, dpr) {
      const w = canvas.width,
        h = canvas.height;
      if (!pixels || pixels.width !== w || pixels.height !== h) pixels = ctx.createImageData(w, h);
      const out = pixels.data,
        values = data.values,
        e = camera.matrix.elements,
        r = camera.radius * dpr;
      out.fill(0);
      for (const tile of data.ranges)
        for (let i = tile.start * 8, end = (tile.start + tile.count) * 8; i < end; i += 8) {
          const x = values[i],
            y = values[i + 1],
            z = values[i + 2],
            depth = x * e[2] + y * e[6] + z * e[10];
          const scale = r / (1 - 0.105 * depth);
          const sx = w * 0.5 + scale * (x * e[0] + y * e[4] + z * e[8]),
            sy = h * 0.5 - scale * (x * e[1] + y * e[5] + z * e[9]);
          const rad = Math.max(0.6, values[i + 7] * scale * 0.007),
            inv = 1 / (rad * rad);
          const left = Math.max(0, Math.ceil(sx - rad - 0.5)),
            right = Math.min(w - 1, Math.floor(sx + rad - 0.5));
          const top = Math.max(0, Math.ceil(sy - rad - 0.5)),
            bottom = Math.min(h - 1, Math.floor(sy + rad - 0.5));
          for (let by = top; by <= bottom; by++)
            for (let bx = left; bx <= right; bx++) {
              const dx = bx + 0.5 - sx,
                dy = by + 0.5 - sy,
                t = Math.min(1, Math.max(0, ((dx * dx + dy * dy) * inv - 0.07) / 0.93));
              const alpha =
                values[i + 6] * (0.88 + 0.12 * Math.max(0, Math.min(depth, 1))) * (1 - t * t * (3 - 2 * t));
              if (alpha < 0.001) continue;
              const at = (by * w + bx) * 4,
                mul = 1 - alpha;
              out[at] = values[i + 3] * alpha * 255 + out[at] * mul;
              out[at + 1] = values[i + 4] * alpha * 255 + out[at + 1] * mul;
              out[at + 2] = values[i + 5] * alpha * 255 + out[at + 2] * mul;
              out[at + 3] = alpha * 255 + out[at + 3] * mul;
            }
        }
      for (let p = 0; p < out.length; p += 4)
        if (out[p + 3] > 0 && out[p + 3] < 255) {
          const factor = 255 / out[p + 3];
          out[p] *= factor;
          out[p + 1] *= factor;
          out[p + 2] *= factor;
        }
      ctx.putImageData(pixels, 0, 0);
    },
    dispose() {
      pixels = null;
    },
  };
}
export function makeRenderer(canvas, forceCanvas = false) {
  const gl = forceCanvas
    ? null
    : canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'low-power',
      });
  return gl ? webgl(canvas, gl) : raster(canvas);
}
