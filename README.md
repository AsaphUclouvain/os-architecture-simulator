# OS & computer architecture simulator

Interactive simulations for operating systems and computer architecture (LINFO1252): the von Neumann machine,
memory and malloc, paging, scheduling, synchronisation (including spinlocks and cache coherence), file descriptors, disks and booting Linux. Each one has a
theory panel and a reading reference (OSTEP, CS:APP, the LINFO1252 slides or a Linux manual page).

Live: https://asaphuclouvain.github.io/os-architecture-simulator/

Run locally: open `index.html` in a browser, or `python3 -m http.server` in this folder. No build step.

## Tests

```
node tests/run.js                 # sim contract, known-answer tests, list of sims without tests
python3 tests/browser/smoke.py    # every sim in a real browser at desktop and phone width
```

## Adding a simulation

One template per sim: model in `js/logic/<id>.js`, drawing in `js/views/<id>.js`, known-answer tests in
`tests/sims/<id>.test.js`. Start with `node tools/new-sim.js <id> <category> "<Title>"` and see
[CONTRIBUTING.md](CONTRIBUTING.md) for the rules (source required, tests required).

## Design and themes

The look is shared with the System Design Flows site: warm paper (light) and charcoal (dark) palettes, a serif display face, 1px rules and no thick bars. The theme button sits top right and the choice is shared by the three sites.

- `css/style.css` holds the component styles, written with fixed colours. **Do not link it directly.** After editing it, run `node tools/theme-css.js`: it writes `css/themed.css`, where every colour is a variable with a light and a dark value, and every border is thinned to 1px. `node tools/theme-css.js --check` fails if `themed.css` is out of date.
- `css/site.css` is this site's own design layer (left rail, overview, simulation page). The Network lab and System Design Flows have their own looks; nothing is shared between the three.
- `js/theme.js` maps the fixed colours the simulations draw with to the current theme (same mapping as the CSS), and `js/chrome.js` draws the top bar and the line icons.
