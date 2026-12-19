import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractSalaryHkd, scoreText } from '../src/score.js';

test('strong match scores 75', () => {
  const r = scoreText('Project Coordinator (Fit-out) — HK$25,000-32,000 hospital fit-out');
  assert.equal(r.score, 75);
  assert.equal(r.salaryHkd, 32000);
  assert.equal(r.verdict, 'Strong match — shortlist');
});

test('perfect match caps at 100', () => {
  const r = scoreText('Architect / Project Manager, fit-out — HK$45,000');
  assert.equal(r.score, 100);
});

test('below-floor admin role scores 0', () => {
  const r = scoreText('Admin Clerk — HK$18,000 filing and data entry');
  assert.equal(r.score, 0);
  assert.equal(r.salaryMeetsFloor, false);
});

test('salary formats: k suffix, bare number, none', () => {
  assert.equal(extractSalaryHkd('HK$38k'), 38000);
  assert.equal(extractSalaryHkd('salary 26000'), 26000);
  assert.equal(extractSalaryHkd('no money here'), null);
});
