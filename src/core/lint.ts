import type { Finding, LintRule, Severity } from './types';

/**
 * Requirement-quality linter. Rules follow the spirit of the INCOSE Guide to Writing
 * Requirements: a requirement must be necessary, singular, unambiguous, verifiable and complete.
 * Deterministic on purpose: an auditor must get the same answer twice.
 */

const VAGUE_TERMS = [
  'fast', 'quick', 'quickly', 'rapid', 'rapidly', 'user-friendly', 'user friendly', 'easy', 'easily',
  'simple', 'adequate', 'adequately', 'appropriate', 'appropriately', 'sufficient', 'sufficiently',
  'flexible', 'robust', 'efficient', 'efficiently', 'reasonable', 'reasonably',
  'minimal', 'minimize', 'maximize', 'optimize', 'optimal', 'approximately', 'several',
  'many', 'few', 'etc', 'seamless', 'seamlessly', 'intuitive', 'state-of-the-art',
  'as soon as possible', 'timely', 'significant', 'acceptable',
];

const ESCAPE_CLAUSES = [
  'if possible', 'where possible', 'as far as possible', 'if practical', 'where practical',
  'if necessary', 'as necessary', 'as needed', 'where applicable', 'if applicable', 'to the extent',
  'as required', 'when required',
];

const TBD_PATTERN = /\b(tbd|tbc|tba|to be (?:determined|defined|confirmed))\b/i;

/** Words that describe a quantifiable property; if present, a number should be too. */
const QUANTIFIABLE = [
  'time', 'within', 'response', 'latency', 'delay', 'duration', 'rate', 'speed', 'accuracy',
  'precision', 'volume', 'flow', 'pressure', 'temperature', 'battery', 'threshold', 'limit',
  'frequency', 'interval', 'timeout', 'throughput', 'capacity', 'dose', 'dosage', 'level',
];

const ACCEPTANCE_PATTERN =
  /(acceptance criteria|acceptance:|verification method|verified by|verify by|given\b[\s\S]*\bwhen\b[\s\S]*\bthen\b|fit criterion)/i;

const WEIGHTS: Record<Severity, number> = { critical: 35, major: 20, minor: 8 };

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findTerms(text: string, terms: string[]): string[] {
  const found: string[] = [];
  for (const t of terms) {
    const re = new RegExp(`(^|[^a-z0-9-])${escapeRe(t)}(?=$|[^a-z0-9-])`, 'i');
    if (re.test(text)) found.push(t);
  }
  return found;
}

function finding(key: string, rule: LintRule, severity: Severity, message: string, fix: string): Finding {
  return { key, rule, severity, message, fix };
}

/** Description without the acceptance-criteria section, so that test wording does not trigger statement rules. */
function statementBody(description: string): string {
  const cut = description.search(/acceptance criteria|verification method|acceptance:/i);
  return cut >= 0 ? description.slice(0, cut) : description;
}

/** Work item keys and document IDs ("SRS-02", "PUMP-12") are not quantities. */
const ID_TOKEN = /\b[A-Z][A-Z0-9_]*-\d+\b/g;

const countShall = (text: string) => (text.toLowerCase().match(/\b(shall|must)\b/g) ?? []).length;

export interface LintResult {
  findings: Finding[];
  /** 0..100, 100 = no findings. */
  score: number;
}

export function lintRequirement(key: string, summary: string, description: string): LintResult {
  const body = statementBody(description);
  const statement = `${summary}\n${body}`;
  const full = `${summary}\n${description}`;
  const findings: Finding[] = [];

  // The summary usually restates the description's statement, so count one or the other, not both.
  const bodyShalls = countShall(body);
  const shallCount = bodyShalls > 0 ? bodyShalls : countShall(summary);
  if (shallCount === 0) {
    findings.push(finding(key, 'REQ_NO_SHALL', 'major',
      'No binding keyword: the statement does not say "shall" (or "must").',
      'Rewrite as "The <system> shall <capability> <condition>".'));
  } else if (shallCount > 1) {
    findings.push(finding(key, 'REQ_NOT_SINGULAR', 'major',
      `Not singular: ${shallCount} "shall" statements in one requirement.`,
      'Split into one requirement per "shall" so each can be verified on its own.'));
  }

  if (TBD_PATTERN.test(full)) {
    findings.push(finding(key, 'REQ_TBD', 'critical',
      'Incomplete: contains TBD/TBC placeholders.',
      'Resolve the open value before baselining; an auditor treats TBD as a missing requirement.'));
  }

  const vague = findTerms(statement, VAGUE_TERMS);
  if (vague.length > 0) {
    findings.push(finding(key, 'REQ_VAGUE_TERM', 'major',
      `Ambiguous wording: ${vague.map((v) => `"${v}"`).join(', ')}.`,
      'Replace each vague term with a measurable value and unit (e.g. "within 2 s", "±5 %").'));
  }

  const escapes = findTerms(statement, ESCAPE_CLAUSES);
  if (escapes.length > 0) {
    findings.push(finding(key, 'REQ_ESCAPE_CLAUSE', 'major',
      `Escape clause makes it unverifiable: ${escapes.map((v) => `"${v}"`).join(', ')}.`,
      'State the exact condition under which the requirement applies, or remove the clause.'));
  }

  if (/\band\/or\b/i.test(statement)) {
    findings.push(finding(key, 'REQ_AND_OR', 'minor',
      'Uses "and/or", which leaves two readings open.',
      'Decide between "and" and "or", or split the requirement.'));
  }

  const quantifiable = findTerms(statement, QUANTIFIABLE);
  if (quantifiable.length > 0 && !/\d/.test(statement.replace(ID_TOKEN, ''))) {
    findings.push(finding(key, 'REQ_NOT_MEASURABLE', 'major',
      `Talks about ${quantifiable.map((v) => `"${v}"`).join(', ')} but gives no number.`,
      'Add a quantitative criterion with a unit and tolerance so a test can pass or fail.'));
  }

  if (!ACCEPTANCE_PATTERN.test(full)) {
    findings.push(finding(key, 'REQ_NO_ACCEPTANCE', 'minor',
      'No acceptance criteria or verification method.',
      'Add "Acceptance criteria:" (or Given/When/Then) describing how the requirement is verified.'));
  }

  const penalty = findings.reduce((sum, f) => sum + WEIGHTS[f.severity], 0);
  return { findings, score: Math.max(0, 100 - penalty) };
}
