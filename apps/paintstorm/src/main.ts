import { registerWorker } from 'iii-browser-sdk';
import './styles.css';

const III = import.meta.env.VITE_III_URL ?? 'ws://localhost:49134';
const iii = registerWorker(III);

const $ = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`element not found: ${id}`);
  return el;
};

iii.registerFunction('browser::dom::setText', async (p: { id: string; text: string }) => {
  $(p.id).textContent = p.text;
  return { ok: true };
});

iii.registerFunction(
  'browser::dom::appendText',
  async (p: { id: string; text: string }) => {
    $(p.id).appendChild(document.createTextNode(p.text));
    return { ok: true };
  },
);

iii.registerFunction('browser::dom::clearChildren', async (p: { id: string }) => {
  $(p.id).replaceChildren();
  return { ok: true };
});

iii.registerFunction(
  'browser::dom::createElement',
  async (p: {
    parentId: string;
    tag: string;
    id?: string;
    className?: string;
    text?: string;
    attributes?: Record<string, string>;
  }) => {
    const el = document.createElement(p.tag);
    if (p.id) el.id = p.id;
    if (p.className) el.className = p.className;
    if (p.text != null) el.textContent = p.text;
    if (p.attributes) {
      for (const [k, v] of Object.entries(p.attributes)) el.setAttribute(k, v);
    }
    $(p.parentId).appendChild(el);
    return { ok: true };
  },
);

iii.registerFunction('browser::dom::removeElement', async (p: { id: string }) => {
  $(p.id).remove();
  return { ok: true };
});

iii.registerFunction(
  'browser::dom::setAttribute',
  async (p: { id: string; name: string; value: string }) => {
    $(p.id).setAttribute(p.name, p.value);
    return { ok: true };
  },
);

iii.registerFunction(
  'browser::dom::setProperty',
  async (p: { id: string; name: string; value: unknown }) => {
    (($(p.id) as unknown) as Record<string, unknown>)[p.name] = p.value;
    return { ok: true };
  },
);

iii.registerFunction(
  'browser::dom::getProperty',
  async (p: { id: string; name: string }) => {
    return {
      value: (($(p.id) as unknown) as Record<string, unknown>)[p.name],
    };
  },
);

iii.registerFunction(
  'browser::dom::setStyle',
  async (p: { id: string; name: string; value: string }) => {
    ($(p.id) as HTMLElement).style.setProperty(p.name, p.value);
    return { ok: true };
  },
);

iii.registerFunction(
  'browser::dom::setCssVariable',
  async (p: { name: string; value: string }) => {
    document.documentElement.style.setProperty(p.name, p.value);
    return { ok: true };
  },
);

const eventBindings = new Map<string, EventListener>();

iii.registerFunction(
  'browser::dom::addEventListener',
  async (p: {
    id: string;
    event: string;
    trigger: { function_id: string; payload?: unknown };
  }) => {
    const key = `${p.id}::${p.event}::${p.trigger.function_id}`;
    const existing = eventBindings.get(key);
    if (existing) $(p.id).removeEventListener(p.event, existing);
    const listener: EventListener = () => {
      void iii.trigger({
        function_id: p.trigger.function_id,
        payload: p.trigger.payload ?? {},
      });
    };
    $(p.id).addEventListener(p.event, listener);
    eventBindings.set(key, listener);
    return { ok: true };
  },
);

iii.registerFunction('browser::document::setTitle', async (p: { title: string }) => {
  document.title = p.title;
  return { ok: true };
});

iii.registerFunction(
  'browser::storage::local::set',
  async (p: { key: string; value: string }) => {
    localStorage.setItem(p.key, p.value);
    return { ok: true };
  },
);

iii.registerFunction('browser::storage::local::get', async (p: { key: string }) => {
  return { value: localStorage.getItem(p.key) };
});

iii.registerFunction('browser::audio::beep', async (p: { freq: number; ms: number }) => {
  const ctx = new AudioContext();
  await ctx.resume();
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = p.freq;
  g.gain.value = 0.06;
  o.connect(g);
  g.connect(ctx.destination);
  o.start();
  window.setTimeout(() => {
    o.stop();
    void ctx.close();
  }, p.ms);
  return { ok: true };
});
