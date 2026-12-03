import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSearchQuery, inferFabric, inferPieces, facetAlignmentScore, semanticBlendWeight } from '../services/searchQueryIntel.js';

test('fabric: named fabric is found, longer names win, substrings do not fire', () => {
  assert.equal(inferFabric('need cambric fabric'), 'cambric');
  assert.equal(inferFabric('cotton silk kurta'), 'cotton silk');
  assert.equal(inferFabric('winter khaddar suit'), 'khaddar');
  assert.equal(inferFabric('black heels'), null);
  assert.equal(inferFabric('netting pattern'), null, '"net" must be a whole word');
});

test('pieces: 2 piece / 3-piece / 3pc / 3p / three piece', () => {
  assert.equal(inferPieces('2 piece shalwar kameez'), 2);
  assert.equal(inferPieces('stitched 3-piece'), 3);
  assert.equal(inferPieces('lawn 3pc suit'), 3);
  assert.equal(inferPieces('navy 3p lawn'), 3);
  assert.equal(inferPieces('three piece suit'), 3);
  assert.equal(inferPieces('size 3 shirt'), null);
  assert.equal(inferPieces('black heels for a party'), null);
});

const prod = (o) => ({ name: 'Kurta Trouser', description: '', subCategory: '2-piece', dressStyle: 'shalwar-kameez', primaryColor: 'Pink', colors: ['Pink'], occasion: [], ...o });

test('a product with the requested fabric, piece count and shade outranks near misses', () => {
  const s = analyzeSearchQuery('cambric 2 piece shalwar kameez in baby pink');
  assert.equal(s.fabric, 'cambric');
  assert.equal(s.pieces, 2);
  const exact = facetAlignmentScore(s, prod({ fabric: 'Cambric', pieceDetails: { totalCount: 2 }, primaryExactColor: 'baby pink', exactColors: ['baby pink'] }));
  const wrongFabric = facetAlignmentScore(s, prod({ fabric: 'Lawn', pieceDetails: { totalCount: 2 }, primaryExactColor: 'baby pink', exactColors: ['baby pink'] }));
  const wrongPieces = facetAlignmentScore(s, prod({ fabric: 'Cambric', pieceDetails: { totalCount: 3 }, primaryExactColor: 'baby pink', exactColors: ['baby pink'] }));
  const otherShade = facetAlignmentScore(s, prod({ fabric: 'Cambric', pieceDetails: { totalCount: 2 }, primaryExactColor: 'magenta', exactColors: ['magenta'] }));
  assert.ok(exact > wrongFabric && exact > wrongPieces && exact > otherShade, JSON.stringify({ exact, wrongFabric, wrongPieces, otherShade }));
});

test('unknown fabric or piece count is neither rewarded nor punished like a wrong one', () => {
  const s = analyzeSearchQuery('cambric 2 piece suit');
  const unknown = facetAlignmentScore(s, prod({ subCategory: 'suit' }));
  const wrong = facetAlignmentScore(s, prod({ subCategory: 'suit', fabric: 'Lawn', pieceDetails: { totalCount: 3 } }));
  assert.ok(unknown > wrong);
});

test('queries without fabric / piece count score exactly as before', () => {
  const s = analyzeSearchQuery('black heels for a party');
  assert.equal(s.fabric, null);
  assert.equal(s.pieces, null);
  const a = facetAlignmentScore(s, prod({ fabric: 'Lawn', pieceDetails: { totalCount: 3 } }));
  const b = facetAlignmentScore(s, prod({ fabric: 'Silk', pieceDetails: { totalCount: 2 } }));
  assert.equal(a, b);
});

test('a query that pins down several facts leans on facets, not the embedding', () => {
  assert.ok(semanticBlendWeight(90, false, 4) < semanticBlendWeight(90, false, 1));
});
