# Quickstart

A quickstart example project that shows you how to scaffold a cross-language project, compose Python and TypeScript workers, and incrementally add functionality to a live system with zero downtime.

| Worker                     | Language   | Function               | Does                                                                 |
| -------------------------- | ---------- | ---------------------- | -------------------------------------------------------------------- |
| `caller-worker`            | TypeScript | `math::add_two_numbers` | Calls `math::add` (Python) and returns the result                   |
| `paintstorm-orchestrator`  | TypeScript | `demo::run`             | `trigger`s `browser::*` handlers on the tab ([apps/paintstorm](apps/paintstorm)) |

Continue with the tutorial at: https://iii.dev/docs/quickstart

### Browser worker (minimal)

The page is ~40 lines of TypeScript: **`registerFunction`** for real APIs — `document`, `localStorage`, **`CanvasRenderingContext2D`**, `document.title`. The orchestrator only **`trigger`s** those ids.

1. Run iii + **`paintstorm-orchestrator`**, then `cd apps/paintstorm && npm run dev`.
2. Open the app, click **Run backend demo** (or invoke **`demo::run`**).

Set **`VITE_III_URL`** if the WebSocket is not `ws://localhost:49134`.

The **`math-worker`** folder is for the main tutorial; it is optional for this demo.
