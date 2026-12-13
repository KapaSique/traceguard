/**
 * Demo dataset: firmware of an infusion pump (IEC 62304 software, ISO 14971 risk management).
 * It is deliberately imperfect so every TraceGuard rule has something to find:
 * an uncontrolled hazard, failing / stale / missing verification, vague requirements,
 * an orphan test and an untraced change.
 */
export type DemoKind = 'hazard' | 'requirement' | 'implementation' | 'test';
export type DemoState = 'todo' | 'inprogress' | 'done';

export interface DemoItem {
  id: string;
  kind: DemoKind;
  summary: string;
  description: string;
  state: DemoState;
  links?: string[];
  extraLabels?: string[];
}

export const DEMO_LABEL = 'traceguard-demo';

export const DEMO_ITEMS: DemoItem[] = [
  // Hazards (ISO 14971)
  { id: 'H1', kind: 'hazard', state: 'todo', summary: 'HAZ-01 Free flow of medication when the cassette is removed',
    description: 'Harm: overdose. Cause: gravity flow when the cassette is removed during infusion. Severity: critical.',
    links: ['R1'] },
  { id: 'H2', kind: 'hazard', state: 'todo', summary: 'HAZ-02 Downstream occlusion not detected',
    description: 'Harm: under-dose of critical medication. Cause: kinked line or closed clamp. Severity: serious.',
    links: ['R2'] },
  { id: 'H3', kind: 'hazard', state: 'todo', summary: 'HAZ-03 Overdose from repeated patient-controlled bolus requests',
    description: 'Harm: opioid overdose, respiratory depression. Cause: no lockout between bolus doses. Severity: critical.',
    links: ['R3'] },
  { id: 'H4', kind: 'hazard', state: 'todo', summary: 'HAZ-04 Infusion stops silently on battery depletion',
    description: 'Harm: therapy interruption. Cause: battery empties without warning. Severity: serious.',
    links: ['R5'] },
  { id: 'H5', kind: 'hazard', state: 'todo', summary: 'HAZ-05 Air in the infusion line not detected',
    description: 'Harm: air embolism. Cause: air bubble passes the pumping segment undetected. Severity: critical.' },
  { id: 'H6', kind: 'hazard', state: 'todo', summary: 'HAZ-06 Wrong infusion rate programmed for a high-alert drug',
    description: 'Harm: overdose. Cause: keying error (e.g. 50 instead of 5 mL/h). Severity: critical.',
    links: ['R7'] },

  // Software requirements (IEC 62304 5.2)
  { id: 'R1', kind: 'requirement', state: 'done', summary: 'SRS-01 Anti-free-flow clamp engages on cassette removal',
    description: 'The pump shall close the anti-free-flow clamp within 0.5 s of cassette removal.\nAcceptance criteria: remove the cassette during infusion at 999 mL/h; no flow is measured after 0.5 s in 20 of 20 runs.',
    links: ['S1', 'T1'] },
  { id: 'R2', kind: 'requirement', state: 'done', summary: 'SRS-02 Occlusion alarm',
    description: 'The pump shall raise an occlusion alarm quickly when the downstream pressure is too high.',
    links: ['S2', 'T2'] },
  { id: 'R3', kind: 'requirement', state: 'done', summary: 'SRS-03 Bolus lockout interval',
    description: 'The pump shall reject a patient-controlled bolus request made less than 15 min after the previous bolus.\nAcceptance criteria: request a second bolus at 14 min; the request is rejected and logged.',
    links: ['S3', 'T3'] },
  { id: 'R4', kind: 'requirement', state: 'done', summary: 'SRS-04 Delivery rate accuracy',
    description: 'The pump shall deliver the programmed rate with an accuracy of ±5 % between 1 and 999 mL/h.\nAcceptance criteria: gravimetric test per IEC 60601-2-24 at 1, 25 and 999 mL/h.',
    links: ['S4', 'T4'] },
  { id: 'R5', kind: 'requirement', state: 'inprogress', summary: 'SRS-05 Low battery alarm',
    description: 'The pump shall raise a low-battery alarm when 30 min of infusion time remain at the current rate.\nAcceptance criteria: discharge to 31 min remaining; alarm sounds within 60 s of crossing 30 min.',
    links: ['S5', 'T5'] },
  { id: 'R6', kind: 'requirement', state: 'done', summary: 'SRS-06 Event log',
    description: 'The pump shall record alarms and/or user actions to the event log if possible. Retention period: TBD.',
    links: ['S6'] },
  { id: 'R7', kind: 'requirement', state: 'todo', summary: 'SRS-07 Drug library hard limits',
    description: 'The pump shall reject, within 1 s of entry, any infusion rate above the hard limit set for the selected drug in the drug library.\nAcceptance criteria: program heparin at hard limit + 1 mL/h; programming is rejected with message HL-01.',
    links: ['T7'] },
  { id: 'R8', kind: 'requirement', state: 'done', summary: 'SRS-08 Door-open stop',
    description: 'The pump shall stop the infusion within 1 s when the pump door is opened.\nAcceptance criteria: open the door at 500 mL/h; flow stops within 1 s in 10 of 10 runs.',
    links: ['S8', 'T8'] },
  { id: 'R9', kind: 'requirement', state: 'inprogress', summary: 'SRS-09 Alarm silencing',
    description: 'Alarm silencing shall be intuitive and user-friendly for nurses.',
    links: ['S9'] },

  // Implementation work items
  { id: 'S1', kind: 'implementation', state: 'done', summary: 'Implement clamp driver with watchdog', description: 'GPIO driver and safety watchdog for the anti-free-flow clamp.' },
  { id: 'S2', kind: 'implementation', state: 'done', summary: 'Pressure sensor sampling and occlusion detector', description: 'Sample the downstream pressure sensor at 100 Hz and run the occlusion detector.' },
  { id: 'S3', kind: 'implementation', state: 'done', summary: 'PCA bolus lockout timer', description: 'Persistent lockout timer that survives a power cycle.' },
  { id: 'S4', kind: 'implementation', state: 'done', summary: 'Stepper motor rate controller', description: 'Closed-loop rate controller for the peristaltic stepper motor.' },
  { id: 'S5', kind: 'implementation', state: 'inprogress', summary: 'Battery fuel-gauge integration', description: 'Read remaining capacity from the fuel gauge and estimate remaining infusion time.' },
  { id: 'S6', kind: 'implementation', state: 'done', summary: 'Event log ring buffer in flash', description: 'Wear-levelled ring buffer for alarms and user actions.' },
  { id: 'S8', kind: 'implementation', state: 'done', summary: 'Door switch interrupt handler', description: 'Interrupt handler that stops the motor when the door switch opens.' },
  { id: 'S9', kind: 'implementation', state: 'inprogress', summary: 'Alarm silence UI flow', description: 'Two-step silence flow on the touch screen.' },
  { id: 'S10', kind: 'implementation', state: 'done', summary: 'Refactor display driver for the new LCD panel', description: 'Port the display driver to the new supplier panel.' },

  // Verification tests (IEC 62304 5.7)
  { id: 'T1', kind: 'test', state: 'done', summary: 'TC-01 Cassette removal free-flow test', description: 'Steps: start infusion at 999 mL/h, remove cassette, measure flow for 2 s.\nExpected: no flow after 0.5 s.' },
  { id: 'T2', kind: 'test', state: 'done', summary: 'TC-02 Occlusion alarm at high pressure', description: 'Steps: close downstream clamp during infusion.\nExpected: occlusion alarm.' },
  { id: 'T3', kind: 'test', state: 'inprogress', extraLabels: ['failed'], summary: 'TC-03 Bolus lockout enforcement', description: 'Steps: request bolus, wait 14 min, request again.\nExpected: second request rejected.\nLast run: FAILED, second bolus accepted after a power cycle.' },
  { id: 'T4', kind: 'test', state: 'done', summary: 'TC-04 Gravimetric rate accuracy', description: 'Steps: gravimetric measurement at 1, 25 and 999 mL/h for 60 min each.\nExpected: error within tolerance.' },
  { id: 'T5', kind: 'test', state: 'todo', summary: 'TC-05 Low battery alarm timing', description: 'Steps: discharge battery under load.\nExpected: alarm at 30 min remaining.' },
  { id: 'T7', kind: 'test', state: 'todo', summary: 'TC-07 Drug library hard limit rejection', description: 'Steps: program heparin above hard limit.\nExpected: rejected with HL-01.' },
  { id: 'T8', kind: 'test', state: 'done', summary: 'TC-08 Door-open stop', description: 'Steps: open door at 500 mL/h.\nExpected: flow stops within 1 s.' },
  { id: 'T11', kind: 'test', state: 'done', summary: 'TC-11 Legacy keypad beep test', description: 'Steps: press each key.\nExpected: beep. (Keypad was removed in hardware rev C.)' },
];

/** After tests pass, this requirement is reworded, which makes its passed test stale (suspect trace). */
export const REWORD = {
  id: 'R4',
  description:
    'The pump shall deliver the programmed rate with an accuracy of ±3 % between 1 and 999 mL/h.\nAcceptance criteria: gravimetric test per IEC 60601-2-24 at 1, 25 and 999 mL/h.',
};
