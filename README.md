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
