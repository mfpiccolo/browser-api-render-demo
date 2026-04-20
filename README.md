# Quickstart

Example iii project: a **TypeScript orchestrator** runs a **business-shaped demo** (expense report approval) while a **browser tab** only registers thin `browser::*` handlers (DOM text, `localStorage`, CSS variables, title, audio, progress). No canvas — the story is easy to read.

| Worker                    | Language   | Function         | Does                                                                 |
| ------------------------- | ---------- | ---------------- | -------------------------------------------------------------------- |
| `paintstorm-orchestrator` | TypeScript | `tutorial::beat` | **Expense approval demo** → `browser::*` ([apps/paintstorm](apps/paintstorm)) |

More iii docs: https://iii.dev/docs/quickstart

### Engine workers (`config.yaml`)

The bundled config enables **`iii-observability`**, **`iii-state`** (KV store for the state API), **`iii-queue`** (named queues / `TriggerAction.Enqueue`), and your **`paintstorm-orchestrator`** app worker. State and queue data persist under `./data/` (gitignored). Start iii from the repo root so `./workers/paintstorm-orchestrator` resolves.

### Expense approval demo

**Scenario (fictional):** open case → policy checklist → full ERP-style JSON → approver confidence → post to accounting (demo `localStorage` + beep).

**What to notice**

- **Plain-English explanations**: Each response includes **`explain`** — `summary`, numbered **`happened`** steps (what the orchestration did), one **`iii`** takeaway, and **`stats`** (`triggerCount`, `durationMs`).
- **Live UI without client timers**: Sweeps use `await sleep` + many `trigger` calls inside **one** worker invocation; the tab does not own business logic or pacing.
- **Pacing**: **Start** then **Continue** for each step, or check **Run all steps (one click)** for `{ chainAll: true }` (single long invocation).

1. Run iii + **`paintstorm-orchestrator`**, then `cd apps/paintstorm && npm run dev`.
2. **Start** — step 1 runs (includes a validation sweep). Use **Continue** for steps 2–5, or **Run all steps** for one-shot.
3. Set **`VITE_III_URL`** if the WebSocket is not `ws://localhost:49134`.
