import { registerWorker, Logger, TriggerAction } from 'iii-sdk';

const iii = registerWorker(
  process.env.III_URL ?? 'ws://localhost:49134',
  { workerName: 'expense-tutorial' },
);
const logger = new Logger();

const MAX_BEAT = 4;
const STATE_SCOPE = 'expense-tutorial';
const UI_KEY = 'ui';
const SESSION_KEY = 'session';
const TAB_PREFIX = 'browser::tab::';

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildExpenseReport(seed: number) {
  const r = mulberry32(seed);
  const pick = (a: number, b: number) => a + r() * (b - a);
  const id = `EXP-${(seed >>> 0).toString(16).toUpperCase().slice(0, 6)}`;
  return {
    reportId: id,
    employee: { id: 'E-10492', name: 'Jordan Lee', costCenter: 'ENG-PLAT' },
    totals: {
      submittedUsd: 1842.55 + pick(0, 120),
      policyCapUsd: 2000,
      fx: { eurToUsd: 1.08 + pick(0, 0.02) },
    },
    lineItems: Array.from({ length: 5 }, (_, i) => ({
      lineId: `L${i + 1}`,
      merchant: ['SaaS vendor', 'Airline', 'Hotel', 'Meals', 'Ground transit'][i]!,
      amountUsd: 120 + pick(0, 400),
      category: ['software', 'travel', 'lodging', 'meals', 'transport'][i]!,
      receiptPresent: r() > 0.08,
    })),
    policy: {
      perDiemExceeded: false,
      duplicateInvoiceRisk: pick(0, 0.15),
      approverBand: 'L2',
    },
    audit: {
      checksum: ((seed * 2654435761) ^ 0xcafebabe) >>> 0,
      ingestBatch: `ING-${(seed & 0xffff).toString(16)}`,
    },
  };
}

type ExplainStep = { title: string; detail: string };

type BeatExplain = {
  title: string;
  summary: string;
  happened: ExplainStep[];
  iii: string;
};

const EXPLAIN: Record<number, BeatExplain> = {
  0: {
    title: '1 · Open the case',
    summary:
      'Finance opens one expense report. The backend validates while the UI updates in real time — without logic in the tab.',
    happened: [
      {
        title: 'Load report id',
        detail:
          'Orchestrator derived a report id from the session seed and told the browser to show it.',
      },
      {
        title: 'Live validation sweep',
        detail:
          'One handler looped with sleep + state writes. No setInterval in the browser.',
      },
    ],
    iii: 'Each UI tick was a state::set fan-out via state-type triggers.',
  },
  1: {
    title: '2 · Policy and risk checks',
    summary:
      'Rules engines stream partial results. Here, checklist rows appear in batches — same idea as a scoring service filling a dashboard.',
    happened: [
      { title: 'Reset checklist', detail: 'Cleared the checklist area before new rows.' },
      {
        title: 'Batch updates',
        detail:
          'Each tick updated a rule outcome. Could be a React table; here it is plain text.',
      },
      { title: 'Risk readout', detail: 'Rolling hints like an ops console.' },
    ],
    iii: 'Arrays from the worker become lines — one snapshot, every tab in sync.',
  },
  2: {
    title: '3 · Full report payload',
    summary:
      'ERP-shaped JSON: lines, FX, policy. The browser does not parse it — it only displays what state holds.',
    happened: [
      {
        title: 'Compile sweep',
        detail: 'Progress while the worker pretends to roll up buckets (timing only).',
      },
      { title: 'Ship the blob', detail: 'One snapshot put the JSON into the <pre>.' },
    ],
    iii: 'Heavy objects cross once via state; tabs are dumb viewers.',
  },
  3: {
    title: '4 · Approver decision',
    summary:
      'Go / no-go: accent color, confidence text, a simple bar built from characters.',
    happened: [
      {
        title: 'Visual state',
        detail: 'CSS variables carried “approved” styling from the snapshot.',
      },
      {
        title: 'Confidence sweep',
        detail: 'Numbers ramped to mimic model confidence settling.',
      },
    ],
    iii: 'Ordered state writes drive every connected tab simultaneously.',
  },
  4: {
    title: '5 · Post to accounting',
    summary:
      'Commit: title + audible chime — Web APIs invoked per-tab.',
    happened: [
      { title: 'Notify', detail: 'Title + beep = “saved” (audio needs a prior user gesture).' },
    ],
    iii: 'One orchestrator file; the browser only exposes capability functions.',
  },
};

type Op = { fn: string; payload: Record<string, unknown> };

type UiState = {
  status: string;
  stepLabel: string;
  startDisabled: boolean;
  nextDisabled: boolean;
  autoChain: boolean;
  callout: string;
  headline: string;
  liveMetricA: string;
  liveMetricB: string;
  checklist: string;
  reportJson: string;
  eventLog: string;
  progressPct: number;
  accent: string;
  title: string;
  explain: BeatExplain | null;
  explainStats: { triggerCount: number; durationMs: number } | null;
  explainChainAll: boolean;
};

function defaultUi(): UiState {
  return {
    status: 'Ready — press Start',
    stepLabel: '',
    startDisabled: false,
    nextDisabled: true,
    autoChain: false,
    callout: '—',
    headline: '—',
    liveMetricA: '—',
    liveMetricB: '—',
    checklist: '—',
    reportJson: '—',
    eventLog: '',
    progressPct: 0,
    accent: '#475569',
    title: 'iii · expense approval demo',
    explain: null,
    explainStats: null,
    explainChainAll: false,
  };
}

let ui: UiState = defaultUi();
let generation = 0;

function buildOps(u: UiState): Op[] {
  const ops: Op[] = [
    { fn: 'setTitle', payload: { title: u.title } },
    { fn: 'setText', payload: { id: 'status', text: u.status } },
    { fn: 'setText', payload: { id: 'stepLabel', text: u.stepLabel } },
    { fn: 'setProperty', payload: { id: 'start', name: 'disabled', value: u.startDisabled } },
    { fn: 'setProperty', payload: { id: 'next', name: 'disabled', value: u.nextDisabled } },
    { fn: 'setProperty', payload: { id: 'autoChain', name: 'checked', value: u.autoChain } },
    { fn: 'setText', payload: { id: 'callout', text: u.callout } },
    { fn: 'setText', payload: { id: 'headline', text: u.headline } },
    { fn: 'setText', payload: { id: 'liveMetricA', text: u.liveMetricA } },
    { fn: 'setText', payload: { id: 'liveMetricB', text: u.liveMetricB } },
    { fn: 'setText', payload: { id: 'checklist', text: u.checklist } },
    { fn: 'setText', payload: { id: 'reportJson', text: u.reportJson } },
    { fn: 'setText', payload: { id: 'eventLog', text: u.eventLog } },
    { fn: 'setStyle', payload: { id: 'progressBar', name: 'width', value: `${u.progressPct}%` } },
    {
      fn: 'setAttribute',
      payload: { id: 'progressWrap', name: 'aria-valuenow', value: String(u.progressPct) },
    },
    { fn: 'setCssVariable', payload: { name: '--accent', value: u.accent } },
    {
      fn: 'setCssVariable',
      payload: { name: '--tutorial-progress', value: `${u.progressPct}%` },
    },
    { fn: 'clearChildren', payload: { id: 'explain' } },
  ];

  if (!u.explain) {
    ops.push({
      fn: 'createElement',
      payload: {
        parentId: 'explain',
        tag: 'p',
        className: 'muted',
        text: 'Press Start to run step 1.',
      },
    });
    return ops;
  }

  const ns = `explain-${u.explain.title.replace(/\W+/g, '_').slice(0, 24)}`;
  ops.push({
    fn: 'createElement',
    payload: { parentId: 'explain', tag: 'h2', text: u.explain.title },
  });
  if (u.explainChainAll) {
    ops.push({
      fn: 'createElement',
      payload: {
        parentId: 'explain',
        tag: 'p',
        className: 'modeNote',
        text: 'All five steps ran in one long orchestrator call (chainAll).',
      },
    });
  }
  ops.push({
    fn: 'createElement',
    payload: { parentId: 'explain', tag: 'p', className: 'summary', text: u.explain.summary },
  });
  ops.push({
    fn: 'createElement',
    payload: {
      parentId: 'explain',
      tag: 'p',
      className: 'explainOlLabel',
      text: 'What happened (step by step)',
    },
  });

  const olId = `${ns}-ol`;
  ops.push({
    fn: 'createElement',
    payload: { parentId: 'explain', tag: 'ol', id: olId },
  });
  u.explain.happened.forEach((step, i) => {
    const liId = `${olId}-li-${i}`;
    ops.push({ fn: 'createElement', payload: { parentId: olId, tag: 'li', id: liId } });
    ops.push({ fn: 'createElement', payload: { parentId: liId, tag: 'strong', text: step.title } });
    ops.push({ fn: 'appendText', payload: { id: liId, text: ` — ${step.detail}` } });
  });

  const iiiPid = `${ns}-iii`;
  ops.push({
    fn: 'createElement',
    payload: { parentId: 'explain', tag: 'p', id: iiiPid, className: 'iiiPoint' },
  });
  ops.push({
    fn: 'createElement',
    payload: { parentId: iiiPid, tag: 'strong', text: 'iii takeaway' },
  });
  ops.push({ fn: 'appendText', payload: { id: iiiPid, text: ` — ${u.explain.iii}` } });

  if (u.explainStats) {
    const statsId = `${ns}-stats`;
    ops.push({
      fn: 'createElement',
      payload: { parentId: 'explain', tag: 'p', id: statsId, className: 'stats' },
    });
    ops.push({
      fn: 'createElement',
      payload: { parentId: statsId, tag: 'strong', text: 'This invocation' },
    });
    ops.push({
      fn: 'appendText',
      payload: {
        id: statsId,
        text: ` — ${u.explainStats.triggerCount} state writes in ${(u.explainStats.durationMs / 1000).toFixed(2)}s.`,
      },
    });
  }
  return ops;
}

let publishCount = 0;
let publishStart = 0;
function resetPublishCounter() {
  publishCount = 0;
  publishStart = Date.now();
}
function getPublishStats() {
  return { triggerCount: publishCount, durationMs: Date.now() - publishStart };
}

async function publish() {
  generation += 1;
  publishCount += 1;
  const ops = buildOps(ui);
  await iii.trigger({
    function_id: 'state::set',
    payload: {
      scope: STATE_SCOPE,
      key: UI_KEY,
      value: { generation, ops, ts: Date.now() },
    },
  });
}

function appendLog(line: string) {
  ui.eventLog = ui.eventLog ? `${ui.eventLog}\n${line}` : line;
}

async function persistSession(seed: number, lastBeat: number, reportId: string) {
  await iii.trigger({
    function_id: 'state::set',
    payload: {
      scope: STATE_SCOPE,
      key: SESSION_KEY,
      value: { seed, lastBeat, reportId, updatedAt: Date.now() },
    },
  });
}

async function readSession(): Promise<
  { seed: number; lastBeat: number; reportId: string } | null
> {
  const r = (await iii.trigger({
    function_id: 'state::get',
    payload: { scope: STATE_SCOPE, key: SESSION_KEY },
  })) as { seed: number; lastBeat: number; reportId: string } | null;
  return r ?? null;
}

/** Durable audit — see iii-queue-processing skill (`TriggerAction.Enqueue`). */
async function enqueueAuditEvent(seed: number, beat: number, reportId: string) {
  const result = (await iii.trigger({
    function_id: 'tutorial::auditRecord',
    payload: { seed, beat, reportId },
    action: TriggerAction.Enqueue({ queue: 'expense-audit' }),
  })) as { messageReceiptId?: string };
  logger.info('audit enqueue', { messageReceiptId: result?.messageReceiptId, seed, beat });
}

async function runValidationSweep(seed: number) {
  const r = mulberry32(seed ^ 0xace);
  const ticks = 20;
  for (let i = 0; i < ticks; i++) {
    const pct = Math.round(((i + 1) / ticks) * 100);
    const fraud = Math.max(2, 22 - (i / Math.max(1, ticks - 1)) * 18 + r() * 2);
    ui.liveMetricA = `Validation ${pct}% complete`;
    ui.liveMetricB = `Model: duplicate-risk ~ ${fraud.toFixed(1)}%`;
    ui.progressPct = pct;
    ui.callout =
      i % 4 === 0 ? 'Engine-driven UI' : i % 4 === 1 ? 'No client timer' : 'Ordered triggers';
    if (i % 5 === 0) appendLog(`[ingest] t+${(i * 0.1).toFixed(1)}s batch checkpoint`);
    await publish();
    await sleep(100);
  }
}

async function runRulesSweep(seed: number) {
  const lines = [
    'Receipt attached for L1',
    'Merchant in allow-list',
    'Category vs. GL code OK',
    'FX within policy band',
    'No duplicate invoice hash',
    'Per-diem cap respected',
    'Approver band = L2',
  ];
  const r = mulberry32(seed ^ 0x51d);
  let acc = '';
  const ticks = lines.length;
  for (let t = 0; t < ticks; t++) {
    acc += (acc ? '\n' : '') + `☑ ${lines[t]}`;
    ui.checklist = acc;
    ui.liveMetricB = `Rules passed ${t + 1} / ${ticks}`;
    ui.progressPct = Math.round(((t + 1) / ticks) * 100);
    ui.liveMetricA = `Risk band: ${r() > 0.5 ? 'LOW' : 'MED'}`;
    await publish();
    await sleep(120);
  }
}

async function runCompileSweep() {
  for (let i = 0; i <= 16; i++) {
    ui.liveMetricA = `Rolling up line items… ${i} / 16`;
    ui.progressPct = Math.round((i / 16) * 100);
    await publish();
    await sleep(75);
  }
}

function confidenceBar(pct: number): string {
  const n = Math.min(20, Math.max(0, Math.round(pct / 5)));
  return `${'█'.repeat(n)}${'░'.repeat(20 - n)} ${pct.toFixed(0)}%`;
}

async function runApprovalSweep(r: () => number) {
  for (let i = 0; i < 14; i++) {
    const pct = 55 + (i / 13) * 41 + r() * 2;
    ui.liveMetricA = `Approver confidence\n${confidenceBar(Math.min(99, pct))}`;
    ui.progressPct = Math.round(((i + 1) / 14) * 100);
    await publish();
    await sleep(90);
  }
}

/** Transient (non-state) effects: invoke directly on every connected tab. */
const knownTabs = new Set<string>();
async function fanOut(fn: string, payload: Record<string, unknown>) {
  const tasks = Array.from(knownTabs).map((tab) =>
    iii
      .trigger({ function_id: `${TAB_PREFIX}${tab}::dom::${fn}`, payload })
      .catch((err) => logger.warn('fanOut failed', { tab, fn, error: String(err) })),
  );
  await Promise.all(tasks);
}

async function runBeat(
  seed: number,
  beat: number,
  opts: { emitExplain: boolean; chainAllExplain?: boolean },
) {
  const report = buildExpenseReport(seed);
  const r = mulberry32(seed ^ beat);

  switch (beat) {
    case 0: {
      ui.eventLog = '';
      ui.checklist = '—';
      ui.accent = '#475569';
      ui.title = `Expense ${report.reportId} · reviewing`;
      ui.headline = `Case ${report.reportId} — ${report.employee.name} · ${report.employee.costCenter}`;
      ui.reportJson = '(full JSON after compile step)';
      appendLog(`[${new Date().toISOString()}] Case ${report.reportId} opened`);
      ui.callout = 'Live updates = state-driven';
      await publish();
      await runValidationSweep(seed);
      ui.headline = `Case ${report.reportId} — validation complete, ready for rules`;
      await publish();
      break;
    }
    case 1: {
      ui.checklist = '';
      ui.callout = 'Batched checklist';
      await publish();
      await runRulesSweep(seed);
      ui.headline = `Case ${report.reportId} — policy checks complete`;
      appendLog(
        `[rules] duplicate-risk floor ${(report.policy.duplicateInvoiceRisk * 100).toFixed(1)}%`,
      );
      await publish();
      break;
    }
    case 2: {
      ui.callout = 'Big JSON, one snapshot';
      await publish();
      await runCompileSweep();
      ui.reportJson = JSON.stringify(report, null, 2);
      ui.headline = `Case ${report.reportId} — compiled payload ready`;
      appendLog(`[compile] audit checksum ${report.audit.checksum.toString(16)}`);
      await publish();
      break;
    }
    case 3: {
      ui.accent = '#15803d';
      ui.callout = 'Chained UI state';
      await publish();
      await runApprovalSweep(r);
      ui.headline = `Case ${report.reportId} — APPROVED (simulated)`;
      appendLog(`[approve] band ${report.policy.approverBand} sign-off`);
      await publish();
      break;
    }
    case 4: {
      ui.callout = 'Web APIs only';
      ui.title = `Expense ${report.reportId} · posted`;
      ui.headline = `Case ${report.reportId} — posted to accounting (demo)`;
      appendLog(
        `[post] commit ${report.audit.checksum.toString(16)} written via state snapshot`,
      );
      ui.progressPct = 100;
      await publish();
      // transient per-tab effect — beep on every connected browser
      await fanOut('beep', { freq: 660, ms: 120 });
      break;
    }
    default:
      throw new Error(`invalid beat ${beat}`);
  }

  await persistSession(seed, beat, report.reportId);
  await enqueueAuditEvent(seed, beat, report.reportId);

  if (opts.emitExplain) {
    const cap = MAX_BEAT + 1;
    ui.explain = EXPLAIN[beat]!;
    ui.explainStats = getPublishStats();
    ui.explainChainAll = opts.chainAllExplain ?? false;
    ui.status =
      beat >= MAX_BEAT ? 'Done — Start again to replay' : 'Continue for the next step';
    ui.stepLabel = `Step ${beat + 1} / ${cap}`;
    ui.startDisabled = false;
    ui.nextDisabled = beat >= MAX_BEAT;
    await publish();
  }
}

iii.registerFunction(
  'tutorial::auditRecord',
  async (payload: { seed: number; beat: number; reportId: string }) => {
    logger.info('tutorial::auditRecord (queue consumer)', payload);
    return { ok: true as const, logged: payload };
  },
);

async function startRunningChrome(beatLabel: number, totalLabel: number) {
  ui.status = `Running step ${beatLabel} / ${totalLabel}…`;
  ui.stepLabel = `Step ${beatLabel} / ${totalLabel}`;
  ui.startDisabled = true;
  ui.nextDisabled = true;
  await publish();
}

async function runChainAll(seed: number) {
  resetPublishCounter();
  const cap = MAX_BEAT + 1;
  await startRunningChrome(1, cap);
  for (let b = 0; b <= MAX_BEAT; b++) {
    if (b > 0) {
      await sleep(450);
      ui.status = `Running step ${b + 1} / ${cap}…`;
      ui.stepLabel = `Step ${b + 1} / ${cap}`;
      await publish();
      await sleep(200);
    }
    await runBeat(seed, b, { emitExplain: false });
  }
  ui.explain = EXPLAIN[MAX_BEAT]!;
  ui.explainStats = getPublishStats();
  ui.explainChainAll = true;
  ui.status = 'Done — Start again to replay';
  ui.stepLabel = `Step ${cap} / ${cap} (done)`;
  ui.startDisabled = false;
  ui.nextDisabled = true;
  await publish();
}

async function runSingleBeat(seed: number, beat: number) {
  resetPublishCounter();
  const cap = MAX_BEAT + 1;
  await startRunningChrome(beat + 1, cap);
  await runBeat(seed, beat, { emitExplain: true, chainAllExplain: false });
}

iii.registerFunction(
  'tutorial::beat',
  async (payload: { seed?: number; beat?: number; chainAll?: boolean }) => {
    const seed = typeof payload.seed === 'number' ? payload.seed >>> 0 : 0;
    const chainAll = payload.chainAll === true;
    if (chainAll) {
      await runChainAll(seed);
      return { ok: true, seed, beat: MAX_BEAT, maxBeat: MAX_BEAT, chainAll: true };
    }
    const beat = typeof payload.beat === 'number' ? payload.beat | 0 : 0;
    if (beat < 0 || beat > MAX_BEAT) return { ok: false, error: 'beat out of range' };
    await runSingleBeat(seed, beat);
    return { ok: true, seed, beat, maxBeat: MAX_BEAT, chainAll: false };
  },
);

iii.registerFunction('tutorial::onStart', async () => {
  const seed = (Math.random() * 0xffffffff) >>> 0;
  await persistSession(seed, -1, '');
  if (ui.autoChain) {
    await runChainAll(seed);
  } else {
    await runSingleBeat(seed, 0);
  }
  return { ok: true, seed, autoChain: ui.autoChain };
});

iii.registerFunction('tutorial::onNext', async () => {
  const session = await readSession();
  if (!session) return { ok: false, error: 'no active session' };
  const { seed, lastBeat } = session;
  if (lastBeat < 0 || lastBeat >= MAX_BEAT) return { ok: false, error: 'no next beat' };
  await runSingleBeat(seed, lastBeat + 1);
  return { ok: true, seed, beat: lastBeat + 1 };
});

iii.registerFunction(
  'tutorial::setAutoChain',
  async (payload: { checked?: boolean }) => {
    ui.autoChain = !!payload.checked;
    await publish();
    return { ok: true, autoChain: ui.autoChain };
  },
);

/** Wire one tab's click events to the worker handlers. Idempotent at the
 *  browser side: addEventListener handler dedupes by key. */
async function bootstrapTab(tabId: string) {
  const bind = (id: string, event: string, function_id: string) =>
    iii.trigger({
      function_id: `${TAB_PREFIX}${tabId}::dom::addEventListener`,
      payload: { id, event, trigger: { function_id, payload: {} } },
    });
  await bind('start', 'click', 'tutorial::onStart');
  await bind('next', 'click', 'tutorial::onNext');
  await bind('autoChain', 'change', 'tutorial::setAutoChain');
  // initial paint — state reactions only fire on subsequent changes,
  // so push the current snapshot directly to this tab.
  await iii.trigger({
    function_id: `${TAB_PREFIX}${tabId}::ui::apply`,
    payload: { new_value: { generation, ops: buildOps(ui) } },
  });
}

function extractTabIds(fnIds: string[]): Set<string> {
  const tabs = new Set<string>();
  for (const id of fnIds) {
    if (!id.startsWith(TAB_PREFIX)) continue;
    if (!id.endsWith('::ui::apply')) continue;
    const tab = id.slice(TAB_PREFIX.length, id.length - '::ui::apply'.length);
    if (tab) tabs.add(tab);
  }
  return tabs;
}

function reconcileTabs(currentIds: string[]) {
  const tabs = extractTabIds(currentIds);
  for (const tab of tabs) {
    if (!knownTabs.has(tab)) {
      knownTabs.add(tab);
      logger.info('tab connected — bootstrapping', { tab });
      bootstrapTab(tab).catch((err) => {
        knownTabs.delete(tab);
        logger.error('bootstrapTab failed', { tab, error: String(err) });
      });
    }
  }
  for (const tab of knownTabs) {
    if (!tabs.has(tab)) {
      knownTabs.delete(tab);
      logger.info('tab disconnected', { tab });
    }
  }
}

iii.onFunctionsAvailable((fns) => {
  reconcileTabs(fns.map((f) => f.function_id));
});

/** onFunctionsAvailable only fires on subsequent change events. Poll once at
 *  startup so any tab that connected before this worker came online still gets
 *  bootstrapped. After the first hit we rely entirely on the live subscription. */
async function pollForTabs() {
  for (let i = 0; i < 30; i++) {
    try {
      const fns = await iii.listFunctions();
      reconcileTabs(fns.map((f) => f.function_id));
    } catch (err) {
      logger.warn('listFunctions poll failed', { error: String(err) });
    }
    if (knownTabs.size > 0) return;
    await sleep(1000);
  }
}

async function bootstrapWorker() {
  ui = defaultUi();
  generation = 0;
  resetPublishCounter();
  await publish();
  void pollForTabs();
}
bootstrapWorker().catch((err) => logger.error('bootstrapWorker failed', { error: String(err) }));

console.log('expense-tutorial — state-driven, multi-tab via iii-state-reactions');
