// The only source inputs apart from the caller are immutable public revisions.
// Prerelease manifests exist only in the temporary installation.
export const reader = {
  version: '4.0.0-rc.0',
  integrity: 'sha512-0mqSDYz5cyt1o8aV26sec2gNbV+AzIKhYsKjkqSYSoHFDyeS9OJ9JAjciEEwyt+GeudP+WVZQQ+HK43q9Z1V+A==',
};

export const sources = {
  footPrint: 'c78e6b884631b3dde96ccf78f9f184ba3732f51d',
  agentfootprint: '79dd71aecc007b178854bc45c5a078fb9cb46bd3',
  'explainable-ui': '2c0c95a409ec8d23de502d2fcb1c8f9826f4698d',
  'footprint-story': 'f6b65882fd57827d38f2a5678af9233923d58762',
  storydeck: 'b6b5dad079e2075e2691f861bb618b4b6eb1eb15',
  'footprint-blueprint': '9f1c441d31084536cbb18d508d505ee3306704bf',
};

const agent = 'agentfootprint';
const ui = 'explainable-ui';
const story = 'footprint-story';
const build = 'npm run build';
const contract = 'npm run test:contract:foottrace';
export const profiles = {
  agentfootprint: {
    checks: [
      build,
      contract,
      'npm test -- test/trace-toolpack test/recorders/observability/recordingParts --maxWorkers=2',
    ],
  },
  'agentfootprint-frontend': {
    parents: [agent],
    checks: ['npm run typecheck', build, 'npm test -- --maxWorkers=2 --minWorkers=1'],
  },
  'agentfootprint-lens': {
    parents: [agent, ui],
    checks: [build, contract, 'node test/saved-cause/check-reader.mjs', 'npm test -- test/saved-cause --maxWorkers=2'],
  },
  'explainable-ui': {
    checks: [
      build,
      'npm exec --no -- vitest run test/component/TraceViewer.test.tsx test/component/NativeRecordedValues.test.tsx src/recordedValues src/recordedRelationships --maxWorkers=2',
    ],
  },
  'footprint-playground': { parents: [ui], checks: ['npm test -- --maxWorkers=2', build] },
  'footprint-story': { checks: ['node --test test/record.test.js test/mapflow-record-size.test.js'] },
  'footprint-conversation-chart': { checks: ['npm test'] },
  'footprintjs-datapipeline': {
    checks: [
      build,
      'npm test -- test/flows.test.ts test/guarded-trace.test.ts test/trace-compression.test.ts test/repository-history-cause.test.ts test/window-cause.test.ts test/packed-reader-integration.test.ts --maxWorkers=2',
      'npm run example',
    ],
  },
  hcifootprint: {
    parents: [agent],
    checks: [
      build,
      'npm test -- test/record-bytes.test.ts test/trace.test.ts test/trace-mutable-values.test.ts --maxWorkers=2',
      'npm run verify --workspace live-desk',
      'npm run verify --workspace onboarding-wizard-demo',
    ],
  },
  storydeck: {
    parents: [story],
    checks: [build, 'npm test -- deck/run/engine.test.js deck/run/run.test.js --maxWorkers=2'],
  },
  storyreel: { parents: [story], checks: ['npm run test:temp -- test/record.test.mjs'] },
  vizfootprint: {
    parents: [agent, story, 'storydeck'],
    checks: [
      build,
      'npm run postprepare',
      'npm run typecheck:demo-agent',
      'npm test -- test/agent-routing src/why src/session/view.why.test.ts src/session/why.narrowed.test.ts --maxWorkers=2',
      'npm test -w vizfootprint-studio -- src/workspace src/report src/story --maxWorkers=2',
      'npm test -w vizfootprint-ui -- src/export/recordedPaint.test.ts src/pointer/recordWords.test.ts --maxWorkers=2',
      'npm test -w vizfootprint-vega-lite -- --maxWorkers=2',
    ],
  },
  'footprint-blueprint': {
    pnpm: true,
    checks: ['npm run typecheck', build, 'npm test -- --maxWorkers=2', 'npm run test:release'],
  },
  'smallbusiness-footprint': {
    pnpm: true,
    parents: ['footprint-blueprint'],
    checks: [
      'npm run typecheck',
      build,
      'npm test -- --maxWorkers=2',
      'npm run quickstart:booking',
      'npm run quickstart:publication',
    ],
  },
};
