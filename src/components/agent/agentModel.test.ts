import { describe, expect, it } from 'vitest';
import type { ModelBlock } from './agentTypes';
import { modelDimensions } from './agentModel';

describe('Agent parametric model dimensions', () => {
  it('measures spaced parts and uses the model units', () => {
    const model: ModelBlock = {
      type: 'model3d',
      title: 'Sensor mount',
      units: 'mm',
      parts: [
        { name: 'Base', shape: 'box', size: [80, 8, 60], position: [0, 4, 0], rotation: [0, 0, 0] },
        { name: 'Post', shape: 'cylinder', size: [12, 40, 12], position: [0, 28, 0], rotation: [0, 0, 0] },
      ],
    };
    expect(modelDimensions(model)).toEqual({ x: 80, y: 48, z: 60 });
  });

  it('accounts for rotation when reporting overall bounds', () => {
    const model: ModelBlock = {
      type: 'model3d',
      title: 'Rotated plate',
      units: 'mm',
      parts: [{ shape: 'box', size: [20, 10, 4], position: [0, 0, 0], rotation: [0, 0, 90] }],
    };
    expect(modelDimensions(model)).toEqual({ x: 10, y: 20, z: 4 });
  });
});
