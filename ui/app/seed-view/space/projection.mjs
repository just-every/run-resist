import { Euler } from 'three/src/math/Euler.js';
import { Matrix4 } from 'three/src/math/Matrix4.js';

export function camera(width, height, azimuth, elevation, zoom, compact) {
  const matrix = new Matrix4().makeRotationFromEuler(new Euler(elevation, azimuth, 0, 'XYZ'));
  const e = matrix.elements;
  const radius = Math.min(width * (compact ? 0.354 : 0.369), height * 0.411) * zoom;
  const cx = width * 0.5,
    cy = height * 0.5;
  function depth(x, y, z) {
    return x * e[2] + y * e[6] + z * e[10];
  }
  function project(x, y, z) {
    const depthValue = depth(x, y, z),
      perspective = 1 / (1 - depthValue * 0.105);
    return {
      x: cx + radius * perspective * (x * e[0] + y * e[4] + z * e[8]),
      y: cy - radius * perspective * (x * e[1] + y * e[5] + z * e[9]),
      z: depthValue,
    };
  }
  return { width, height, cx, cy, radius, matrix, depth, project };
}
