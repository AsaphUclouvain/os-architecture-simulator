# Adding a simulation

Every sim follows the same template, so adding the 30th or the 100th one is the same job: fill in three files.

## The template

| File | What goes in it |
|---|---|
| `js/logic/<id>.js` | The model. Pure functions, no DOM: inputs in, an array of frames out (one frame per step, each with a `msg`). |
| `js/views/<id>.js` | The drawing and the controls, plus the registration: title, description, **theory panel** and **source**. |
| `tests/sims/<id>.test.js` | One or two **known-answer** cases, worked out by hand or taken from a textbook example. |

Create all three from the template, with the script tags added to `index.html`:

```
node tools/new-sim.js <id> <category> "<Title>"
# category: circuits | machine | memory | proc | sync | linux
```

Then replace every `TODO`. Look at `js/views/disk.js` + `js/logic/disk.js` + `tests/sims/disk.test.js` for a
small complete example, or `peterson` / `condvar` for sims where the user picks the interleaving.

## The rules (enforced, not optional)

1. **Every sim has a source.** `OS.register` checks each sim against `OS.SIM_REQUIRED` in `js/core.js`: `id`,
   `cat`, `title`, `desc`, `theory`, `source` and `mount` are required, and none may still say `TODO`. The source
   must name OSTEP, CS:APP, the LINFO1252 slides or a Linux manual page, with the chapter or section. A sim that
   breaks the contract opens as an error page and makes `node tests/run.js` fail.
2. **Logic and drawing are separate.** Nothing in `js/logic/` may touch the DOM: the tests load it in Node.
3. **Every new sim ships with tests.** `node tests/run.js` fails for any sim that has no `tests/sims/<id>.test.js`,
   unless it is on the legacy list `tests/untested.txt` (sims written before the template). Nothing new goes on
   that list. When you add tests for a legacy sim, delete its line.
4. **Known answers come from outside the program.** Work the expected value out by hand, or use a textbook
   example, and say where it comes from in a comment. Never paste the program's own output as the expected value.

## Checking a change

```
node tests/run.js                 # contract + known-answer tests + coverage list (Node 18+, no install)
python3 tests/browser/smoke.py    # opens every sim at 1440 px and 390 px (needs: pip install playwright)
```

`smoke.py` fails on a JavaScript error, a missing source line, or a page that scrolls sideways on a phone, and
saves a screenshot of every sim in `/tmp/sim-shots/` so you can look at the layout.

## Touching an older sim

Older sims live in the grouped files in `js/sims/` and `js/machine/`. When you change one, move it to the template
first: its model into `js/logic/<id>.js`, its drawing and registration into `js/views/<id>.js`, its tests into
`tests/sims/<id>.test.js`, and remove it from `tests/untested.txt`.

## Shared helpers

- `OS.layout(el, sim)` gives the standard page: `controls`, `stage`, `explain`, plus the theory panel and source.
- `OS.Player(controls, { render })` gives Back / Step / Run / speed for an array of frames: `P.load(frames)`.
- `OS.Diagram(w, h)` gives an SVG with `node`, `wire`, `zone`, `text` and `label` (see `js/diagram.js`).
- `OS.field`, `OS.select`, `OS.input`, `OS.btn` (always give a tooltip), `OS.table`, `OS.msg`.
- Sim order on the dashboard: registration order, or `after: '<id>'` to sit after a sim (`after: '^'` = first in
  its category).
