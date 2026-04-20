import { registerWorker, Logger } from 'iii-sdk';

const iii = registerWorker(
  process.env.III_URL ?? 'ws://localhost:49134',
  { workerName: 'browser-demo-orchestrator' },
);
const logger = new Logger();

/**
 * Calls the tab’s registered Browser API wrappers via trigger — no graph, no UI framework.
 */
iii.registerFunction('demo::run', async () => {
  await iii.trigger({
    function_id: 'browser::dom::setText',
    payload: { id: 'log', text: '' },
  });

  await iii.trigger({
    function_id: 'browser::meta::title',
    payload: { title: 'iii · tab driven by worker' },
  });

  await iii.trigger({
    function_id: 'browser::dom::setText',
    payload: { id: 'line1', text: 'Line 1: set from TypeScript orchestrator via iii.' },
  });

  await iii.trigger({
    function_id: 'browser::dom::setText',
    payload: {
      id: 'line2',
      text: 'Line 2: same pattern — trigger → engine → WebSocket → your handler.',
    },
  });

  await iii.trigger({
    function_id: 'browser::storage::local::set',
    payload: { key: 'demo:kv', value: `ts=${Date.now()}` },
  });

  const got = (await iii.trigger({
    function_id: 'browser::storage::local::get',
    payload: { key: 'demo:kv' },
  })) as { value: string | null };

  await iii.trigger({
    function_id: 'browser::dom::setText',
    payload: { id: 'kv', text: got.value ?? '(null)' },
  });

  await iii.trigger({ function_id: 'browser::canvas::clear', payload: { id: 'cv' } });

  await iii.trigger({
    function_id: 'browser::canvas::fillRect',
    payload: {
      id: 'cv',
      x: 10,
      y: 10,
      w: 100,
      h: 40,
      color: 'rgba(37, 99, 235, 0.65)',
    },
  });

  await iii.trigger({
    function_id: 'browser::canvas::fillRect',
    payload: {
      id: 'cv',
      x: 120,
      y: 30,
      w: 90,
      h: 50,
      color: 'rgba(147, 51, 234, 0.5)',
    },
  });

  await iii.trigger({
    function_id: 'browser::dom::logLine',
    payload: { id: 'log', line: `storage round-trip: ${got.value}` },
  });

  await iii.trigger({
    function_id: 'browser::dom::logLine',
    payload: { id: 'log', line: 'canvas: CanvasRenderingContext2D.fillRect' },
  });

  logger.info('demo::run finished');
  return { ok: true };
});

console.log('browser-demo-orchestrator — demo::run');
