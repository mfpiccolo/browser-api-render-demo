import { registerWorker } from 'iii-browser-sdk';
import './styles.css';

const III = import.meta.env.VITE_III_URL ?? 'ws://localhost:49134';
const iii = registerWorker(III);

/** Per-tab id makes every browser independently addressable by the worker
 *  (so listener wiring + initial paint fan out to each connected tab). */
const tabId = crypto.randomUUID();
const PREFIX = `browser::tab::${tabId}`;

const $ = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`element not found: ${id}`);
  return el;
};

type Op = { fn: string; payload: Record<string, unknown> };

/** All DOM mutations are these tiny primitives. The renderer dispatches by name;
 *  the worker can also invoke any of them directly via their registered ids. */
const PRIMS: Record<string, (p: Record<string, unknown>) => void | Promise<void>> = {
  setText: (p) => {
    $(p.id as string).textContent = p.text as string;
  },
  appendText: (p) => {
    $(p.id as string).appendChild(document.createTextNode(p.text as string));
  },
  clearChildren: (p) => {
    $(p.id as string).replaceChildren();
  },
  createElement: (p) => {
    const el = document.createElement(p.tag as string);
    if (p.id) el.id = p.id as string;
    if (p.className) el.className = p.className as string;
    if (p.text != null) el.textContent = p.text as string;
    const attrs = p.attributes as Record<string, string> | undefined;
    if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    $(p.parentId as string).appendChild(el);
  },
  removeElement: (p) => {
    $(p.id as string).remove();
  },
  setAttribute: (p) => {
    $(p.id as string).setAttribute(p.name as string, p.value as string);
  },
  setProperty: (p) => {
    (($(p.id as string) as unknown) as Record<string, unknown>)[p.name as string] = p.value;
  },
  setStyle: (p) => {
    ($(p.id as string) as HTMLElement).style.setProperty(
      p.name as string,
      p.value as string,
    );
  },
  setCssVariable: (p) => {
    document.documentElement.style.setProperty(p.name as string, p.value as string);
  },
  setTitle: (p) => {
    document.title = p.title as string;
  },
  beep: async (p) => {
    const ctx = new AudioContext();
    await ctx.resume();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = p.freq as number;
    g.gain.value = 0.06;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    window.setTimeout(() => {
      o.stop();
      void ctx.close();
    }, p.ms as number);
  },
};

/** Expose every primitive as an addressable function. */
for (const [fn, impl] of Object.entries(PRIMS)) {
  iii.registerFunction(`${PREFIX}::dom::${fn}`, async (p: Record<string, unknown>) => {
    await impl(p);
    return { ok: true };
  });
}

/** Read-side primitive (worker may probe DOM). */
iii.registerFunction(
  `${PREFIX}::dom::getProperty`,
  async (p: { id: string; name: string }) => ({
    value: (($(p.id) as unknown) as Record<string, unknown>)[p.name],
  }),
);

/** Generic event binding. Forwards DOM events into a worker function call,
 *  bundling common form-control values so handlers don't need a follow-up read. */
iii.registerFunction(
  `${PREFIX}::dom::addEventListener`,
  async (p: {
    id: string;
    event: string;
    trigger: { function_id: string; payload?: Record<string, unknown> };
  }) => {
    const listener: EventListener = (e) => {
      const target = e.target as
        | (HTMLInputElement & { checked?: boolean; value?: string })
        | null;
      const payload = {
        ...(p.trigger.payload ?? {}),
        ...(target && 'checked' in target ? { checked: target.checked } : {}),
        ...(target && 'value' in target ? { value: target.value } : {}),
      };
      void iii.trigger({ function_id: p.trigger.function_id, payload });
    };
    $(p.id).addEventListener(p.event, listener);
    return { ok: true };
  },
);

type Snapshot = { generation: number; ops: Op[] } | null;
type StateEvent = {
  new_value?: Snapshot;
  old_value?: Snapshot;
  key?: string;
  event_type?: string;
};

/** Reactive renderer — fired by the engine whenever the UI snapshot in state changes.
 *  Idempotently re-applies the full op list, so any tab can join late or refresh
 *  and still end up at the exact state the worker last published. */
iii.registerFunction(`${PREFIX}::ui::apply`, async (event: StateEvent | Snapshot) => {
  const snap: Snapshot =
    event && typeof event === 'object' && 'new_value' in event
      ? (event.new_value ?? null)
      : (event as Snapshot);
  if (!snap || !Array.isArray(snap.ops)) return { ok: true, applied: 0 };
  for (const op of snap.ops) {
    const impl = PRIMS[op.fn];
    if (!impl) continue;
    try {
      await impl(op.payload);
    } catch {
      // best-effort renderer: skip ops referencing not-yet-existent ids
    }
  }
  return { ok: true, applied: snap.ops.length };
});

/** Subscribe this tab to UI snapshot changes (iii-state-reactions). */
iii.registerTrigger({
  type: 'state',
  function_id: `${PREFIX}::ui::apply`,
  config: { scope: 'expense-tutorial', key: 'ui' },
});
