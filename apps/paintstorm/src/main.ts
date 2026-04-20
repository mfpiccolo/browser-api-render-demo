import { registerWorker } from 'iii-browser-sdk';
import './styles.css';

const III = import.meta.env.VITE_III_URL ?? 'ws://localhost:49134';
const el = (id: string) => document.getElementById(id)!;

const iii = registerWorker(III);

/** Each id maps 1:1 to a small Browser API surface — handlers stay one-liners. */
iii.registerFunction('browser::dom::setText', async (p: { id: string; text: string }) => {
  el(p.id).textContent = p.text;
  return { ok: true };
});

iii.registerFunction('browser::dom::logLine', async (p: { id: string; line: string }) => {
  const n = el(p.id);
  n.textContent += (n.textContent ? '\n' : '') + p.line;
  return { ok: true };
});

iii.registerFunction('browser::meta::title', async (p: { title: string }) => {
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

iii.registerFunction(
  'browser::canvas::fillRect',
  async (p: { id: string; x: number; y: number; w: number; h: number; color: string }) => {
    const c = el(p.id) as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    return { ok: true };
  },
);

iii.registerFunction('browser::canvas::clear', async (p: { id: string }) => {
  const c = el(p.id) as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  return { ok: true };
});

document.getElementById('go')!.onclick = () =>
  iii.trigger({ function_id: 'demo::run', payload: {} });

el('status').textContent = 'Ready — backend can trigger browser::*';
