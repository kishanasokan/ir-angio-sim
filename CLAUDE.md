# CLAUDE.md: working rules

IR Angio Suite Simulator: a free browser simulator for students, residents and fellows. Educational only. The product is the **case suite** in `src/suite/`: 32 cases on a deliberately light engine. The older **physics sandbox** (`src/sim/`, `src/render/`, `src/worker/`) is finished and optional; do not extend it unless the owner asks.

## Keep it light

- Read only the files the task touches. `spec/`, `prompts/` and the `docs/M*` plans are history for the sandbox; do not load them for suite work.
- Run only the tests a change affects (`npx vitest run tests/unit/suite.test.ts` takes seconds), then one full check before a pull request. No helper or review agents unless asked.
- Good enough to teach beats physically exact. Do not add solvers or raise fidelity unless a case needs it.

## Where things are

| Path | What |
| --- | --- |
| `src/suite/content/` | `anatomy.ts` (vessels, mm), `devices.ts` (devices, tools, feel), `cases.ts` (the cases) |
| `src/suite/sim/` | `tree`, `nav` (wires and catheters), `flow` (blood and contrast), `sim` (rules, tools, vitals, score), `bot` (plays any case) |
| `src/suite/view/` | The X-ray: `gpu.ts` projects a CT volume (`docs/BODY.md`), `xray.ts` adds vessels, contrast and devices |
| `src/suite/ui/` | The screens and input; `Pads.tsx` holds the touch controls, `Hemo.tsx` the patient monitor |

To add a case, add an entry to `cases.ts`. The unit test plays it with the bot and fails if it cannot be finished. `#case-id` in the address opens it. When a case ends, the page fires an `irsim:case-result` event with the score, errors and missed steps.

## Rules

1. The exact disclaimer (`src/app/disclaimer.ts`) stays on the start screen of every shared build. Brand names carry the trademark notice; no vendor logos or copied screens.
2. Clinical values in `src/suite/content/` are ESTIMATED textbook-typical teaching values. Run `npm run review-list` after changing them, so the reviewer has one list. Values in `/data` keep a unit, a confidence and a source. Ask the owner before guessing anything that changes management.
3. The repository is public. Write teaching text fresh; never copy text or figures from a textbook.
4. `src/suite/sim/` is pure and repeatable: no DOM, no clock, no `Math.random`.
5. Keyboard, mouse, touch and controller go through the one input path (`ui/input.ts`), and everything works on each.
6. A blocked action says why.
7. Dependencies are MIT, BSD or Apache-2.0. No network calls, analytics or accounts; saves stay in the browser.
8. In the sandbox, golden scenes stay green; change an expected value only with the owner's approval and a reason in the commit.

## Commands

`npm run dev`, `npm run build`, `npm test`, `npm run test:e2e`, `npm run lint`, `npm run validate-data`, `npm run review-list`, and `npm run build:artifact` (the Claude artifact build, in `dist-artifact/`).
