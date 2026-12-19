import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankListings, renderMorningReport, summarise } from '../src/report.js';

const scored = [
  { title: 'A', score: 100, salaryHkd: 45000, matchedKeywords: ['architect'], verdict: 'Strong match — shortlist' },
  { title: 'B', score: 50, salaryHkd: 28000, matchedKeywords: ['fit-out'], verdict: 'Possible match — review' },
  { title: 'C', score: 0, salaryHkd: 18000, matchedKeywords: [], verdict: 'Skip' },
];

test('summarise buckets by score', () => {
  const s = summarise(scored);
  assert.equal(s.total, 3);
  assert.equal(s.shortlist.length, 1);
  assert.equal(s.review.length, 1);
  assert.equal(s.skipped.length, 1);
});

test('rankListings sorts descending without mutating input', () => {
  const ranked = rankListings(scored);
  assert.deepEqual(ranked.map((r) => r.title), ['A', 'B', 'C']);
  assert.equal(scored[0].title, 'A');
});

test('morning report carries run id, counts and notes', () => {
  const md = renderMorningReport({
    runId: 'run-1',
    startedAt: '2026-12-19T00:00:00Z',
    finishedAt: '2026-12-19T06:00:00Z',
    scored,
    analystNote: 'A leads.',
    reviewerNote: 'Verified: note matches the scores.',
  });
  assert.match(md, /Night Scout morning report — run-1/);
  assert.match(md, /Shortlist \(≥75\): 1/);
  assert.match(md, /100\/100\*\* A/);
  assert.match(md, /Verified: note matches/);
});
