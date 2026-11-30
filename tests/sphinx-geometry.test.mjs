import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSphinx } from '../app/entrevista/sphinx-scene.ts';

test('a cabeça tem geometria de pontos tridimensional e deformação contínua do rosto', () => {
  const sphinx = createSphinx();
  let pointCount = 0;
  const depths = [];
  const weights = [];
  sphinx.root.traverse(object => {
    if (object instanceof THREE.Points) {
      const positions = object.geometry.getAttribute('position');
      pointCount += positions.count;
      for (let i = 0; i < positions.count; i += 101) depths.push(positions.getZ(i));
      assert.equal(object.geometry.getAttribute('color').count, positions.count);
      const expression = object.geometry.getAttribute('expression');
      assert.equal(expression.count, positions.count);
      for (let i = 0; i < expression.count; i += 101) weights.push(expression.getX(i));
      object.geometry.dispose();
    }
  });
  assert.ok(pointCount > 30000);
  assert.ok(Math.max(...depths) - Math.min(...depths) > .5);
  assert.ok(weights.some(weight => weight > 0 && weight < 1));
  assert.equal(sphinx.eyes.length, 2);
  sphinx.atmosphere.geometry.dispose();
  sphinx.mouth.geometry.dispose();
  sphinx.mouth.material.dispose();
  sphinx.material.dispose();
});
