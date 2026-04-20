import { registerWorker, Logger, TriggerAction } from 'iii-sdk';

const iii = registerWorker(
  process.env.III_URL ?? 'ws://localhost:49134',
  { workerName: 'expense-tutorial' },
);
const logger = new Logger();

const MAX_BEAT = 4;
const STATE_SCOPE = 'expense-tutorial';
const SESSION_KEY = 'current';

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

/** Nested “ERP-shaped” payload — complexity stays in the worker, not the browser. */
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
        title: 'Persist draft key',
        detail: 'localStorage saved the case id so refresh shows the same run.',
      },
      {
        title: 'Live validation sweep',
        detail:
          'One handler looped with sleep + many trigger calls. No setInterval in the browser.',
      },
    ],
    iii: 'Each UI tick was an engine-routed trigger to a tiny browser handler.',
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
          'Each tick added another rule outcome. Could be a React table; here it is plain text.',
      },
      { title: 'Risk readout', detail: 'Rolling hints like an ops console.' },
    ],
    iii: 'Arrays from the worker become lines — one handler appends text.',
  },
  2: {
    title: '3 · Full report payload',
    summary:
      'ERP-shaped JSON: lines, FX, policy. The browser does not parse it — it only displays what the worker sends.',
    happened: [
      {
        title: 'Compile sweep',
        detail: 'Progress while the worker pretends to roll up buckets (timing only).',
      },
      { title: 'Ship the blob', detail: 'One trigger filled the <pre> with stringified JSON.' },
    ],
    iii: 'Heavy objects cross once; the tab is a dumb viewer.',
  },
  3: {
    title: '4 · Approver decision',
    summary:
      'Go / no-go: accent color, confidence text, a simple bar built from characters.',
    happened: [
      {
        title: 'Visual state',
        detail: 'CSS variables carried “approved” styling from the server-driven sequence.',
      },
      {
        title: 'Confidence sweep',
        detail: 'Numbers ramped to mimic model confidence settling.',
      },
    ],
    iii: 'Ordered triggers behave like a short chain of services — iii routes them.',
  },
  4: {
    title: '5 · Post to accounting',
    summary:
      'Commit: storage + title + optional beep — three Web APIs, three handlers.',
    happened: [
      { title: 'Write checkpoint', detail: 'localStorage holds a small JSON blob for this demo.' },
      {
        title: 'Notify',
        detail: 'Title + beep = “saved” (audio needs a prior user gesture).',
      },
    ],
    iii: 'One orchestrator file; the browser only exposes capability functions.',
  },
};

type Stats = { triggerCount: number; durationMs: number };

function createCounter() {
  let triggerCount = 0;
  const t0 = Date.now();
  async function tri(req: Parameters<(typeof iii)['trigger']>[0]) {
    triggerCount += 1;
    return iii.trigger(req);
  }
  function stats(): Stats {
    return { triggerCount, durationMs: Date.now() - t0 };
  }
  return { tri, stats };
}

type Tri = ReturnType<typeof createCounter>['tri'];

async function setText(tri: Tri, id: string, text: string) {
  await tri({ function_id: 'browser::dom::setText', payload: { id, text } });
}
async function appendText(tri: Tri, id: string, text: string) {
  await tri({ function_id: 'browser::dom::appendText', payload: { id, text } });
}
async function clearChildren(tri: Tri, id: string) {
  await tri({ function_id: 'browser::dom::clearChildren', payload: { id } });
}
async function createEl(
  tri: Tri,
  el: {
    parentId: string;
    tag: string;
    id?: string;
    className?: string;
    text?: string;
    attributes?: Record<string, string>;
  },
) {
  await tri({ function_id: 'browser::dom::createElement', payload: el });
}
async function setAttr(tri: Tri, id: string, name: string, value: string) {
  await tri({
    function_id: 'browser::dom::setAttribute',
    payload: { id, name, value },
  });
}
async function setProp(tri: Tri, id: string, name: string, value: unknown) {
  await tri({
    function_id: 'browser::dom::setProperty',
    payload: { id, name, value },
  });
}
async function getProp<T = unknown>(tri: Tri, id: string, name: string): Promise<T> {
  const r = (await tri({
    function_id: 'browser::dom::getProperty',
    payload: { id, name },
  })) as { value: T };
  return r.value;
}
async function setStyle(tri: Tri, id: string, name: string, value: string) {
  await tri({
    function_id: 'browser::dom::setStyle',
    payload: { id, name, value },
  });
}
async function setCssVar(tri: Tri, name: string, value: string) {
  await tri({
    function_id: 'browser::dom::setCssVariable',
    payload: { name, value },
  });
}
async function setTitle(tri: Tri, title: string) {
  await tri({ function_id: 'browser::document::setTitle', payload: { title } });
}
async function localSet(tri: Tri, key: string, value: string) {
  await tri({
    function_id: 'browser::storage::local::set',
    payload: { key, value },
  });
}
async function beep(tri: Tri, freq: number, ms: number) {
  await tri({ function_id: 'browser::audio::beep', payload: { freq, ms } });
}
async function appendLogLine(tri: Tri, id: string, line: string) {
  // Append "(line)\n" with a leading newline only if not first entry.
  const existing = await getProp<string>(tri, id, 'textContent');
  const prefix = existing ? '\n' : '';
  await appendText(tri, id, `${prefix}${line}`);
}
async function setProgress(tri: Tri, value: number) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  await setStyle(tri, 'progressBar', 'width', `${v}%`);
  await setAttr(tri, 'progressWrap', 'aria-valuenow', String(v));
  await setCssVar(tri, '--tutorial-progress', `${v}%`);
}

async function bindEvent(
  tri: Tri,
  id: string,
  event: string,
  function_id: string,
  payload: unknown = {},
) {
  await tri({
    function_id: 'browser::dom::addEventListener',
    payload: { id, event, trigger: { function_id, payload } },
  });
}

type ChromePayload = {
  status: string;
  stepLabel: string;
  startDisabled: boolean;
  nextDisabled: boolean;
  autoDisabled: boolean;
};

async function applyChrome(tri: Tri, c: ChromePayload) {
  await setText(tri, 'status', c.status);
  await setText(tri, 'stepLabel', c.stepLabel);
  await setProp(tri, 'start', 'disabled', c.startDisabled);
  await setProp(tri, 'next', 'disabled', c.nextDisabled);
  await setProp(tri, 'autoChain', 'disabled', c.autoDisabled);
}

async function renderExplain(
  tri: Tri,
  beat: number,
  explain: BeatExplain,
  invStats: Stats,
  chainAll: boolean,
) {
  const root = 'explain';
  const ns = `explain-${beat}-${Date.now().toString(36)}`;
  await clearChildren(tri, root);

  await createEl(tri, { parentId: root, tag: 'h2', id: `${ns}-h2`, text: explain.title });

  if (chainAll) {
    await createEl(tri, {
      parentId: root,
      tag: 'p',
      id: `${ns}-mode`,
      className: 'modeNote',
      text: 'All five steps ran in one long orchestrator call (chainAll).',
    });
  }

  await createEl(tri, {
    parentId: root,
    tag: 'p',
    id: `${ns}-summary`,
    className: 'summary',
    text: explain.summary,
  });

  await createEl(tri, {
    parentId: root,
    tag: 'p',
    id: `${ns}-olLabel`,
    className: 'explainOlLabel',
    text: 'What happened (step by step)',
  });

  const olId = `${ns}-ol`;
  await createEl(tri, { parentId: root, tag: 'ol', id: olId });

  for (let i = 0; i < explain.happened.length; i++) {
    const step = explain.happened[i]!;
    const liId = `${ns}-li-${i}`;
    await createEl(tri, { parentId: olId, tag: 'li', id: liId });
    await createEl(tri, { parentId: liId, tag: 'strong', id: `${liId}-strong`, text: step.title });
    await appendText(tri, liId, ` — ${step.detail}`);
  }

  const iiiPid = `${ns}-iii`;
  await createEl(tri, { parentId: root, tag: 'p', id: iiiPid, className: 'iiiPoint' });
  await createEl(tri, {
    parentId: iiiPid,
    tag: 'strong',
    id: `${iiiPid}-strong`,
    text: 'iii takeaway',
  });
  await appendText(tri, iiiPid, ` — ${explain.iii}`);

  const statsId = `${ns}-stats`;
  await createEl(tri, { parentId: root, tag: 'p', id: statsId, className: 'stats' });
  await createEl(tri, {
    parentId: statsId,
    tag: 'strong',
    id: `${statsId}-strong`,
    text: 'This invocation',
  });
  await appendText(
    tri,
    statsId,
    ` — ${invStats.triggerCount} engine → browser triggers in ${(invStats.durationMs / 1000).toFixed(2)}s.`,
  );
}

/** Engine KV — see iii-state-management skill (`state::set`). */
async function persistSessionState(seed: number, beat: number, reportId: string) {
  await iii.trigger({
    function_id: 'state::set',
    payload: {
      scope: STATE_SCOPE,
      key: SESSION_KEY,
      value: { seed, lastBeat: beat, reportId, updatedAt: Date.now() },
    },
  });
  await iii.trigger({
    function_id: 'state::set',
    payload: {
      scope: STATE_SCOPE,
      key: `session:${seed}`,
      value: { lastBeat: beat, reportId, updatedAt: Date.now() },
    },
  });
}

async function readSessionState(): Promise<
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

async function emitExplainAndChrome(
  tri: Tri,
  beat: number,
  explain: BeatExplain,
  invStats: Stats,
  chainAll: boolean,
  chrome: ChromePayload,
) {
  await renderExplain(tri, beat, explain, invStats, chainAll);
  await applyChrome(tri, chrome);
}

async function runValidationSweep(tri: Tri, seed: number) {
  const r = mulberry32(seed ^ 0xace);
  const ticks = 20;
  for (let i = 0; i < ticks; i++) {
    const pct = Math.round(((i + 1) / ticks) * 100);
    const fraud = Math.max(2, 22 - (i / Math.max(1, ticks - 1)) * 18 + r() * 2);
    await setText(tri, 'liveMetricA', `Validation ${pct}% complete`);
    await setText(tri, 'liveMetricB', `Model: duplicate-risk ~ ${fraud.toFixed(1)}%`);
    await setProgress(tri, pct);
    const callout =
      i % 4 === 0 ? 'Engine-driven UI' : i % 4 === 1 ? 'No client timer' : 'Ordered triggers';
    await setText(tri, 'callout', callout);
    if (i % 5 === 0) {
      await appendLogLine(tri, 'eventLog', `[ingest] t+${(i * 0.1).toFixed(1)}s batch checkpoint`);
    }
    await sleep(100);
  }
}

async function runRulesSweep(tri: Tri, seed: number) {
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
    await setText(tri, 'checklist', acc);
    await setText(tri, 'liveMetricB', `Rules passed ${t + 1} / ${ticks}`);
    await setProgress(tri, Math.round(((t + 1) / ticks) * 100));
    await setText(tri, 'liveMetricA', `Risk band: ${r() > 0.5 ? 'LOW' : 'MED'}`);
    await sleep(120);
  }
}

async function runCompileSweep(tri: Tri) {
  for (let i = 0; i <= 16; i++) {
    await setText(tri, 'liveMetricA', `Rolling up line items… ${i} / 16`);
    await setProgress(tri, Math.round((i / 16) * 100));
    await sleep(75);
  }
}

function confidenceBar(pct: number): string {
  const n = Math.min(20, Math.max(0, Math.round(pct / 5)));
  const filled = '█'.repeat(n);
  const empty = '░'.repeat(20 - n);
  return `${filled}${empty} ${pct.toFixed(0)}%`;
}

async function runApprovalSweep(tri: Tri, r: () => number) {
  for (let i = 0; i < 14; i++) {
    const pct = 55 + (i / 13) * 41 + r() * 2;
    await setText(
      tri,
      'liveMetricA',
      `Approver confidence\n${confidenceBar(Math.min(99, pct))}`,
    );
    await setProgress(tri, Math.round(((i + 1) / 14) * 100));
    await sleep(90);
  }
}

async function runBeat(
  seed: number,
  beat: number,
  counter: ReturnType<typeof createCounter>,
  opts: { emitExplain: boolean; chainAllExplain?: boolean },
) {
  const { tri, stats } = counter;
  const report = buildExpenseReport(seed);
  const r = mulberry32(seed ^ beat);

  switch (beat) {
    case 0: {
      await setText(tri, 'eventLog', '');
      await setText(tri, 'checklist', '—');
      await setCssVar(tri, '--accent', '#475569');
      await setTitle(tri, `Expense ${report.reportId} · reviewing`);
      await localSet(tri, 'expense:caseId', report.reportId);
      await setText(
        tri,
        'headline',
        `Case ${report.reportId} — ${report.employee.name} · ${report.employee.costCenter}`,
      );
      await setText(tri, 'reportJson', '(full JSON after compile step)');
      await appendLogLine(
        tri,
        'eventLog',
        `[${new Date().toISOString()}] Case id saved to localStorage`,
      );
      await setText(tri, 'callout', 'Live updates = remote triggers');
      await runValidationSweep(tri, seed);
      await setText(
        tri,
        'headline',
        `Case ${report.reportId} — validation complete, ready for rules`,
      );
      break;
    }
    case 1: {
      await setText(tri, 'checklist', '');
      await setText(tri, 'callout', 'Batched checklist');
      await runRulesSweep(tri, seed);
      await setText(tri, 'headline', `Case ${report.reportId} — policy checks complete`);
      await appendLogLine(
        tri,
        'eventLog',
        `[rules] duplicate-risk floor ${(report.policy.duplicateInvoiceRisk * 100).toFixed(1)}%`,
      );
      break;
    }
    case 2: {
      await setText(tri, 'callout', 'Big JSON, one trigger');
      await runCompileSweep(tri);
      await setText(tri, 'reportJson', JSON.stringify(report, null, 2));
      await setText(tri, 'headline', `Case ${report.reportId} — compiled payload ready`);
      await appendLogLine(
        tri,
        'eventLog',
        `[compile] audit checksum ${report.audit.checksum.toString(16)}`,
      );
      break;
    }
    case 3: {
      await setCssVar(tri, '--accent', '#15803d');
      await setText(tri, 'callout', 'Chained UI state');
      await runApprovalSweep(tri, r);
      await setText(tri, 'headline', `Case ${report.reportId} — APPROVED (simulated)`);
      await appendLogLine(
        tri,
        'eventLog',
        `[approve] band ${report.policy.approverBand} sign-off`,
      );
      break;
    }
    case 4: {
      const commit = JSON.stringify({
        reportId: report.reportId,
        postedAt: Date.now(),
        checksum: report.audit.checksum,
      });
      await setText(tri, 'callout', 'Web APIs only');
      await localSet(tri, 'expense:lastPost', commit);
      await beep(tri, 660, 100);
      await setTitle(tri, `Expense ${report.reportId} · posted`);
      await setText(tri, 'headline', `Case ${report.reportId} — posted to accounting (demo)`);
      await appendLogLine(
        tri,
        'eventLog',
        `[post] saved ${commit.length} B to localStorage expense:lastPost`,
      );
      await setProgress(tri, 100);
      break;
    }
    default:
      throw new Error(`invalid beat ${beat}`);
  }

  const explain = EXPLAIN[beat]!;
  const invStats = stats();
  await persistSessionState(seed, beat, report.reportId);
  await enqueueAuditEvent(seed, beat, report.reportId);

  if (opts.emitExplain) {
    const cap = MAX_BEAT + 1;
    const chrome: ChromePayload = {
      status:
        beat >= MAX_BEAT
          ? 'Done — Start again to replay'
          : 'Continue for the next step',
      stepLabel: `Step ${beat + 1} / ${cap}`,
      startDisabled: false,
      nextDisabled: beat >= MAX_BEAT,
      autoDisabled: false,
    };
    await emitExplainAndChrome(
      tri,
      beat,
      explain,
      invStats,
      opts.chainAllExplain ?? false,
      chrome,
    );
  }

  return { explain, stats: invStats };
}

iii.registerFunction(
  'tutorial::auditRecord',
  async (payload: { seed: number; beat: number; reportId: string }) => {
    logger.info('tutorial::auditRecord (queue consumer)', payload);
    return { ok: true as const, logged: payload };
  },
);

async function runChainAll(seed: number) {
  const counter = createCounter();
  const { tri, stats } = counter;
  const cap = MAX_BEAT + 1;
  await applyChrome(tri, {
    status: 'Running all steps…',
    stepLabel: `Step 1 / ${cap}`,
    startDisabled: true,
    nextDisabled: true,
    autoDisabled: true,
  });
  for (let b = 0; b <= MAX_BEAT; b++) {
    if (b > 0) {
      await sleep(450);
      await setText(tri, 'status', `Running step ${b + 1} / ${cap}…`);
      await sleep(200);
    }
    await runBeat(seed, b, counter, { emitExplain: false });
  }
  await emitExplainAndChrome(tri, MAX_BEAT, EXPLAIN[MAX_BEAT]!, stats(), true, {
    status: 'Done — Start again to replay',
    stepLabel: `Step ${cap} / ${cap} (done)`,
    startDisabled: false,
    nextDisabled: true,
    autoDisabled: false,
  });
}

async function runSingleBeat(seed: number, beat: number) {
  const counter = createCounter();
  const { tri } = counter;
  const cap = MAX_BEAT + 1;
  await applyChrome(tri, {
    status: `Running step ${beat + 1}…`,
    stepLabel: `Step ${beat + 1} / ${cap}`,
    startDisabled: true,
    nextDisabled: true,
    autoDisabled: true,
  });
  await runBeat(seed, beat, counter, { emitExplain: true, chainAllExplain: false });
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
    logger.info('tutorial::beat', { seed, beat });
    await runSingleBeat(seed, beat);
    return { ok: true, seed, beat, maxBeat: MAX_BEAT, chainAll: false };
  },
);

iii.registerFunction('tutorial::onStart', async () => {
  const probe = createCounter();
  const auto = await getProp<boolean>(probe.tri, 'autoChain', 'checked');
  const seed = (Math.random() * 0xffffffff) >>> 0;
  await iii.trigger({
    function_id: 'state::set',
    payload: {
      scope: STATE_SCOPE,
      key: SESSION_KEY,
      value: { seed, lastBeat: -1, reportId: '', updatedAt: Date.now() },
    },
  });
  if (auto) {
    await runChainAll(seed);
  } else {
    await runSingleBeat(seed, 0);
  }
  return { ok: true, seed, auto };
});

iii.registerFunction('tutorial::onNext', async () => {
  const session = await readSessionState();
  if (!session) return { ok: false, error: 'no active session' };
  const { seed, lastBeat } = session;
  if (lastBeat < 0 || lastBeat >= MAX_BEAT) {
    return { ok: false, error: 'no next beat' };
  }
  await runSingleBeat(seed, lastBeat + 1);
  return { ok: true, seed, beat: lastBeat + 1 };
});

let browserReady = false;
async function bootstrapBrowser() {
  const counter = createCounter();
  const { tri } = counter;
  await bindEvent(tri, 'start', 'click', 'tutorial::onStart');
  await bindEvent(tri, 'next', 'click', 'tutorial::onNext');
  await applyChrome(tri, {
    status: 'Ready — press Start',
    stepLabel: '',
    startDisabled: false,
    nextDisabled: true,
    autoDisabled: false,
  });
}

const BROWSER_PROBE_FN = 'browser::dom::addEventListener';

function evaluateBrowserAvailability(ids: Set<string>) {
  const ready = ids.has(BROWSER_PROBE_FN);
  if (ready && !browserReady) {
    browserReady = true;
    logger.info('browser detected — wiring UI');
    bootstrapBrowser().catch((err) => {
      browserReady = false;
      logger.error('bootstrapBrowser failed', { error: String(err) });
    });
  } else if (!ready && browserReady) {
    browserReady = false;
    logger.info('browser disconnected');
  }
}

iii.onFunctionsAvailable((fns) => {
  evaluateBrowserAvailability(new Set(fns.map((f) => f.function_id)));
});

/** onFunctionsAvailable only fires on subsequent change events; poll once at startup
 *  to catch a browser that registered before this worker came online. */
async function pollForBrowserUntilReady() {
  for (let i = 0; i < 60 && !browserReady; i++) {
    try {
      const fns = await iii.listFunctions();
      evaluateBrowserAvailability(new Set(fns.map((f) => f.function_id)));
    } catch (err) {
      logger.warn('listFunctions poll failed', { error: String(err) });
    }
    if (browserReady) return;
    await sleep(1000);
  }
}
void pollForBrowserUntilReady();

console.log('expense-tutorial — tutorial::beat / tutorial::onStart / tutorial::onNext');
