import { describe, expect, it } from 'vitest';
import { lintRequirement } from '../src/core/lint';

const rules = (summary: string, description = '') =>
  lintRequirement('R-1', summary, description).findings.map((f) => f.rule);

describe('lintRequirement', () => {
  it('accepts a well-formed, measurable requirement with acceptance criteria', () => {
    const r = lintRequirement(
      'R-1',
      'Occlusion alarm latency',
      'The pump shall raise an occlusion alarm within 2 s when downstream pressure exceeds 120 kPa.\n' +
        'Acceptance criteria: simulate 125 kPa occlusion; alarm within 2 s in 10/10 runs.',
    );
    expect(r.findings).toEqual([]);
    expect(r.score).toBe(100);
  });

  it('flags missing "shall"', () => {
    expect(rules('Pump displays battery status', 'Acceptance criteria: visual check')).toContain('REQ_NO_SHALL');
  });

  it('flags several "shall" statements as not singular', () => {
    expect(rules('The pump shall beep and the display shall flash')).toContain('REQ_NOT_SINGULAR');
  });

  it('flags vague terms but not hyphenated technical terms', () => {
    const found = lintRequirement('R-1', 'The UI shall be user-friendly and respond quickly', '').findings;
    const vague = found.find((f) => f.rule === 'REQ_VAGUE_TERM');
    expect(vague?.message).toContain('"user-friendly"');
    expect(vague?.message).toContain('"quickly"');
    expect(rules('The pump shall raise a high-priority alarm at 3 s', 'Acceptance criteria: x')).not.toContain(
      'REQ_VAGUE_TERM',
    );
  });

  it('flags escape clauses, and/or and TBD', () => {
    const r = rules('The pump shall log events if possible and/or upload them', 'Retention: TBD');
    expect(r).toEqual(expect.arrayContaining(['REQ_ESCAPE_CLAUSE', 'REQ_AND_OR', 'REQ_TBD']));
  });

  it('flags quantifiable properties without a number', () => {
    expect(rules('The pump shall limit the bolus dose', 'Acceptance criteria: test')).toContain('REQ_NOT_MEASURABLE');
    expect(rules('The pump shall limit the bolus dose to 5 mL', 'Acceptance criteria: test')).not.toContain(
      'REQ_NOT_MEASURABLE',
    );
  });

  it('does not read a requirement ID or work item key as a number', () => {
    expect(rules('SRS-02 The pump shall limit the bolus dose', 'Mitigates PUMP-12. Acceptance criteria: test')).toContain(
      'REQ_NOT_MEASURABLE',
    );
  });

  it('does not count a summary restated in the description as a second "shall"', () => {
    const r = rules(
      'The pump shall stop infusion on occlusion',
      'The pump shall stop infusion within 2 s of detecting an occlusion.\nAcceptance criteria: bench test.',
    );
    expect(r).not.toContain('REQ_NOT_SINGULAR');
    expect(rules('Alarm', 'The pump shall beep. The display shall flash.')).toContain('REQ_NOT_SINGULAR');
  });

  it('does not lint the wording of acceptance criteria as the statement', () => {
    const r = rules(
      'The pump shall stop infusion within 1 s of door opening',
      'Acceptance criteria: the tester shall open the door quickly and the pump shall stop.',
    );
    expect(r).not.toContain('REQ_NOT_SINGULAR');
    expect(r).not.toContain('REQ_VAGUE_TERM');
  });

  it('scores lower with more severe findings', () => {
    const bad = lintRequirement('R-1', 'Fast UI', 'TBD');
    expect(bad.score).toBeLessThan(50);
  });
});
