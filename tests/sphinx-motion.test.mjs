import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sphinxMotion } from '../lib/sphinx-motion.ts';

test('a mandíbula acompanha a voz da entrevistadora e volta a fechar', () => {
  const quiet = sphinxMotion(0, 0, false, false);
  const speech = sphinxMotion(quiet.level, .2, true, false);
  assert.ok(speech.jawY < quiet.jawY);
  assert.ok(speech.mouthScale > quiet.mouthScale);
  const after = sphinxMotion(speech.level, .2, false, false);
  assert.ok(after.mouthScale < speech.mouthScale);
  assert.ok(after.mouthScale > quiet.mouthScale);
});

test('o movimento respeita a preferência de animação reduzida e limita valores', () => {
  const normal = sphinxMotion(0, 5, true, false);
  const reduced = sphinxMotion(0, 5, true, true);
  assert.ok(Math.abs(reduced.jawY) < Math.abs(normal.jawY));
  assert.equal(sphinxMotion(0, Number.NaN, true, false).level, 0);
  assert.equal(sphinxMotion(0, -1, true, false).level, 0);
});
