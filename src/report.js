// Morning-report rendering: pure functions, unit-tested, no I/O.

export function rankListings(scored) {
  return [...scored].sort((a, b) => b.score - a.score);
}

export function summarise(scored) {
  const shortlist = scored.filter((s) => s.score >= 75);
  const review = scored.filter((s) => s.score >= 50 && s.score < 75);
  const skipped = scored.filter((s) => s.score < 50);
  return { total: scored.length, shortlist, review, skipped };
}

function truncate(note) {
  const text = String(note || '').trim();
  if (!text) return '(none)';
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

function line(s) {
  const salary = s.salaryHkd ? `HK$${s.salaryHkd.toLocaleString('en-HK')}` : 'salary n/a';
  const kw = s.matchedKeywords.length ? s.matchedKeywords.join(', ') : 'no keyword match';
  return `- **${s.score}/100** ${s.title} — ${salary} — ${kw} — ${s.verdict}`;
}

export function renderMorningReport({ runId, startedAt, finishedAt, scored, analystNote, reviewerNote }) {
  const { total, shortlist, review, skipped } = summarise(scored);
  const top = rankListings(scored).slice(0, 5);
  return [
    `# Night Scout morning report — ${runId}`,
    '',
    `Shift ran ${startedAt} → ${finishedAt}. Scored ${total} listings overnight.`,
    '',
    `**Shortlist (≥75): ${shortlist.length} · Review (50–74): ${review.length} · Skipped (<50): ${skipped.length}**`,
    '',
    '## Top matches',
    ...(top.length ? top.map(line) : ['- No listings scored.']),
    '',
    '## Analyst note',
    truncate(analystNote),
    '',
    '## Reviewer check',
    truncate(reviewerNote),
    '',
    '_Scoring is transparent and rule-based: +25 per profile keyword, +25 when the extracted salary meets the HK$25,000 floor, capped at 100._',
    '',
  ].join('\n');
}
