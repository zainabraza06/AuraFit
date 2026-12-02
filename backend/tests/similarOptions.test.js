import test from 'node:test';
import assert from 'node:assert/strict';
import { similarLevels, FEW_RESULTS } from '../services/recommendationEngine.js';

const intent = { colorExact: 'navy blue', colorFamily: 'Blue', fabric: 'lawn', pieces: 3, dressStyle: 'kurta', maxBudget: 9000, constraintPriority: ['color', 'pieces', 'fabric'] };

test('similar options keep the colour family and the budget, and loosen one thing at a time', () => {
  const levels = similarLevels(intent);
  assert.ok(levels.length > 1);
  assert.deepEqual([...levels[0].dropped], [], 'first level only widens the exact shade to its colour family');
  for (const l of levels) {
    assert.equal(l.colorMode, 'family');
    assert.ok(!l.dropped.has('budget') && !l.dropped.has('color'));
  }
  for (let i = 1; i < levels.length; i++) assert.equal(levels[i].dropped.size, levels[i - 1].dropped.size + 1);
});

test('a distinctive silhouette is never dropped', () => {
  for (const l of similarLevels({ ...intent, dressStyle: 'lehenga' })) assert.ok(!l.dropped.has('dressStyle'));
});

test('the top-up threshold is above a single card', () => assert.ok(FEW_RESULTS > 1));
