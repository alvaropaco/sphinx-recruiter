import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSphinx } from '../app/entrevista/sphinx-scene.ts';

test('a cabeça tem geometria de pontos tridimensional e mandíbula independente', () => {
  const sphinx = createSphinx();
  let pointCount = 0;
  const depths = [];
  sphinx.root.traverse(object => {
    if (object instanceof THREE.Points) {
      const positions = object.geometry.getAttribute('position');
      pointCount += positions.count;
      for (let i = 0; i < positions.count; i += 101) depths.push(positions.getZ(i));
      assert.equal(object.geometry.getAttribute('color').count, positions.count);
      object.geometry.dispose();
    }
  });
  assert.ok(pointCount > 30000);
  assert.ok(Math.max(...depths) - Math.min(...depths) > .5);
  assert.ok(sphinx.jaw.children.length >= 2);
  assert.ok(sphinx.root.children.includes(sphinx.jaw));
  sphinx.mouth.geometry.dispose();
  sphinx.mouth.material.dispose();
  sphinx.material.dispose();
});
