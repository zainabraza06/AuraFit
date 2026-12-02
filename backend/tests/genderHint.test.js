import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSearchQuery } from '../services/searchQueryIntel.js';

test('baby pink / baby blue are shades, not a request for kids products', () => {
  for (const q of ['2 piece cambric shalwar kameez in baby pink with embroidery', 'baby blue lawn suit']) {
    assert.notEqual(analyzeSearchQuery(q).genderHint, 'kids', q);
  }
});

test('real kids queries are still recognised', () => {
  for (const q of ['kids watch', 'dress for a baby girl', 'baby boy suit', 'toddler shoes', 'frock for my child']) {
    assert.equal(analyzeSearchQuery(q).genderHint, 'kids', q);
  }
});
