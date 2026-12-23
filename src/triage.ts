// Pure triage logic. The MCP layer only exposes it; keeping it pure is what
// lets the agent's tools be unit tested without a model in the loop.

export interface Issue {
  id: number;
  title: string;
  body: string;
  labels: string[];
  reactions: number;
  area?: string;
}

export interface Triage {
  id: number;
  type: 'bug' | 'feature' | 'question' | 'security';
  severity: 'p0' | 'p1' | 'p2' | 'p3';
  area: string;
  owner: string;
  duplicates: { id: number; similarity: number }[];
  suggestedLabels: string[];
  rationale: string[];
}

// Tiny stemmer: "charge", "charged", "charges" all become "charg".
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|e?s|e)$/, '') : w);
const words = (s: string) =>
  new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['the', 'and', 'for', 'when', 'with', 'this', 'that', 'not', 'but'].includes(w)).map(stem));

export function jaccard(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

const AREAS: Record<string, RegExp> = {
  billing: /\b(invoice|billing|charge|refund|payment|card|subscription)\b/i,
  auth: /\b(login|logout|password|sso|saml|oauth|token|session|2fa)\b/i,
  api: /\b(api|endpoint|rate limit|429|webhook|sdk)\b/i,
  mobile: /\b(android|ios|iphone|mobile|app store|flutter)\b/i,
  web: /\b(browser|safari|chrome|firefox|css|page|button)\b/i,
};

export const DEFAULT_OWNERS: Record<string, string> = {
  billing: '@payments-team', auth: '@identity-team', api: '@platform-team', mobile: '@mobile-team', web: '@web-team', general: '@triage-rotation',
};

export function classify(issue: Issue): Pick<Triage, 'type' | 'severity' | 'rationale'> {
  const text = `${issue.title}\n${issue.body}`;
  const rationale: string[] = [];
  let type: Triage['type'] = 'question';
  if (/\b(vulnerab|xss|injection|leak(ed)?|exposed|cve|security)\b/i.test(text)) { type = 'security'; rationale.push('security keywords'); }
  else if (/\b(crash(es)?|error|exception|broken|fails?|bug|regression|500|wrong|charged twice|double charge|twice)\b/i.test(text)) { type = 'bug'; rationale.push('failure keywords'); }
  else if (/\b(feature|support for|would be nice|please add|request|allow)\b/i.test(text)) { type = 'feature'; rationale.push('request keywords'); }
  else rationale.push('no strong signal, treated as question');

  let severity: Triage['severity'] = 'p3';
  if (type === 'security') severity = 'p0';
  else if (type === 'bug') {
    severity = 'p2';
    if (/\b(data loss|charged twice|double charge|all users|production down|outage)\b/i.test(text)) { severity = 'p0'; rationale.push('data loss, money or outage'); }
    else if (/\b(crash|cannot|can't|blocked|500)\b/i.test(text)) { severity = 'p1'; rationale.push('user blocked'); }
    if (issue.reactions >= 20 && severity !== 'p0') { severity = severity === 'p2' ? 'p1' : severity; rationale.push(`${issue.reactions} reactions`); }
  }
  return { type, severity, rationale };
}

export function detectArea(issue: Issue): string {
  if (issue.area) return issue.area;
  // A match in the title is worth two in the body: "App crashes on Android"
  // is a mobile issue even if the body mentions a password.
  let best = { area: 'general', score: 0 };
  for (const [area, re] of Object.entries(AREAS)) {
    const score = (re.test(issue.title) ? 2 : 0) + (re.test(issue.body) ? 1 : 0);
    if (score > best.score) best = { area, score };
  }
  return best.area;
}

export function findDuplicates(issue: Issue, all: Issue[], threshold = 0.35): Triage['duplicates'] {
  return all
    .filter((o) => o.id !== issue.id)
    .map((o) => ({ id: o.id, similarity: Number(jaccard(`${issue.title} ${issue.body}`, `${o.title} ${o.body}`).toFixed(2)) }))
    .filter((d) => d.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3);
}

export function triage(issue: Issue, all: Issue[], owners = DEFAULT_OWNERS): Triage {
  const { type, severity, rationale } = classify(issue);
  const area = detectArea(issue);
  const duplicates = findDuplicates(issue, all);
  if (duplicates.length) rationale.push(`similar to #${duplicates[0].id} (${duplicates[0].similarity})`);
  const suggestedLabels = [type, severity, `area:${area}`, ...(duplicates.length ? ['possible-duplicate'] : [])];
  return { id: issue.id, type, severity, area, owner: owners[area] ?? owners.general, duplicates, suggestedLabels, rationale };
}

export function search(all: Issue[], query: string, limit = 5): Issue[] {
  return all
    .map((i) => ({ i, s: jaccard(query, `${i.title} ${i.body}`) + (i.title.toLowerCase().includes(query.toLowerCase()) ? 1 : 0) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.i);
}
