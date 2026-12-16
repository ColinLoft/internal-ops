import type { ModelBlock, ModelPart } from './agentTypes';

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Local half-extents, matching how the viewer builds each primitive. */
function halfExtents(part: ModelPart): [number, number, number] {
  const [x, y, z] = part.size;
  if (part.shape === 'cylinder' || part.shape === 'cone') return [x / 2, y / 2, x / 2];
  if (part.shape === 'sphere') return [x / 2, x / 2, x / 2];
  if (part.shape === 'torus') {
    const tube = Math.min(y, x) / 2;
    const outer = Math.max(tube, x / 2 - tube) + tube;
    return [outer, outer, tube];
  }
  return [x / 2, y / 2, z / 2];
}

/** Rotates a point by Euler angles in X, then Y, then Z order (three.js 'XYZ'). */
function rotate([x, y, z]: number[], [rx, ry, rz]: number[]) {
  const [a, b, c] = [rad(rx), rad(ry), rad(rz)];
  const y1 = y * Math.cos(a) - z * Math.sin(a);
  const z1 = y * Math.sin(a) + z * Math.cos(a);
  const x2 = x * Math.cos(b) + z1 * Math.sin(b);
  const z2 = -x * Math.sin(b) + z1 * Math.cos(b);
  return [x2 * Math.cos(c) - y1 * Math.sin(c), x2 * Math.sin(c) + y1 * Math.cos(c), z2];
}

/** Overall width, height and depth of the model. */
export function modelDimensions(block: ModelBlock) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const part of block.parts) {
    const [hx, hy, hz] = halfExtents(part);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const point = rotate([sx * hx, sy * hy, sz * hz], part.rotation);
      point.forEach((value, axis) => {
        const world = value + part.position[axis];
        min[axis] = Math.min(min[axis], world);
        max[axis] = Math.max(max[axis], world);
      });
    }
  }
  const round = (value: number) => Number.isFinite(value) ? Math.round(value * 10) / 10 : 0;
  return { x: round(max[0] - min[0]), y: round(max[1] - min[1]), z: round(max[2] - min[2]) };
}
