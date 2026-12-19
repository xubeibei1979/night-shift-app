// Pure scoring logic for Hiring Scout. No Forge imports: unit-testable with node.
// Ported from the Job Scout engine (job-scout-agent/agent.py):
//   +25 per matched profile keyword, +25 if salary >= HK$25,000 floor, cap 100.

export const PROFILE = {
  keywords: ['project coordinator', 'project manager', 'architect', 'fit-out'],
  salaryFloorHkd: 25000,
  location: 'Hong Kong',
};

// Extract the highest plausible monthly salary (HKD) mentioned in free text.
// Handles: HK$32,000 / $32,000 / HKD 32000 / HK$25,000-32,000 / $32k / 32K / salary: 32000
export function extractSalaryHkd(text) {
  if (!text) return null;
  const amounts = [];
  const push = (raw, kSuffix) => {
    let n = Number(String(raw).replace(/,/g, ''));
    if (!Number.isFinite(n)) return;
    if (kSuffix) n *= 1000;
    // Plausible monthly salary band; filters out years, phone fragments, headcounts.
    if (n >= 5000 && n <= 500000) amounts.push(n);
  };
  const t = String(text);
  for (const m of t.matchAll(/(?:hk\$|hkd|\$)\s*([\d][\d,]*)\s*(k)?/gi)) push(m[1], m[2]);
  for (const m of t.matchAll(/\b([\d][\d,]*)\s*k\b/gi)) push(m[1], 'k');
  for (const m of t.matchAll(/salary[^0-9]{0,20}([\d][\d,]*)/gi)) push(m[1], null);
  // Bare range like 25,000-32,000 (upper bound counts, as salary_max did in agent.py)
  for (const m of t.matchAll(/\b([\d]{1,3}(?:,\d{3})+)\s*[-–~]\s*([\d]{1,3}(?:,\d{3})+)\b/g)) {
    push(m[1], null);
    push(m[2], null);
  }
  return amounts.length ? Math.max(...amounts) : null;
}

// Flatten Jira's Atlassian Document Format (description field) to plain text.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join(' ');
  const own = typeof node.text === 'string' ? node.text : '';
  const kids = Array.isArray(node.content) ? node.content.map(adfToText).join(' ') : '';
  return [own, kids].filter(Boolean).join(' ');
}

export function scoreText(text, profile = PROFILE) {
  const haystack = String(text || '').toLowerCase();
  const matchedKeywords = profile.keywords.filter((k) => haystack.includes(k));
  const salaryHkd = extractSalaryHkd(text);
  const salaryMeetsFloor = salaryHkd !== null && salaryHkd >= profile.salaryFloorHkd;
  let score = matchedKeywords.length * 25 + (salaryMeetsFloor ? 25 : 0);
  score = Math.min(score, 100);
  const verdict =
    score >= 75 ? 'Strong match — shortlist' :
    score >= 50 ? 'Possible match — review' :
    score >= 25 ? 'Weak match' : 'Skip';
  return {
    score,
    matchedKeywords,
    salaryHkd,
    salaryFloorHkd: profile.salaryFloorHkd,
    salaryMeetsFloor,
    verdict,
  };
}

export function scoreIssue(issue, profile = PROFILE) {
  const fields = issue?.fields ?? {};
  const text = [fields.summary || '', adfToText(fields.description)].join(' ');
  return { summary: fields.summary || '', ...scoreText(text, profile) };
}
