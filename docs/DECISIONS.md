# Decisions

Each entry: what we decided, why, and what we rejected.

## D1. The OS lab has its own look, not a copy of System Design Flows (2026-12-11)

**What.** The site got its own design layer, `css/site.css`, with a direction called "silicon":

- cool graphite neutrals (hue 260, almost grey) and one phosphor-lime accent (`#c6f432`);
- a grotesk sans with tight tracking, and mono hex addresses (`0x01`, `0x03.02`) for topics and simulations;
- a left rail listing every simulation by topic, always visible on desktop and a drawer behind a menu button on
  tablets and phones (like a docs site);
- an overview whose hero is a chip: a package with pins around a die split into the six topic cores (each core
  jumps to its topic), and topics listed as rows of a memory map rather than a card grid;
- previous and next links at the bottom of every simulation, in the overview's order.

The old shared `css/modern.css` (the same file in all three labs) is gone, and so is the shared top bar in
`js/chrome.js`. The "other labs" links now sit at the foot of the rail.

**Why.** The previous update copied the System Design Flows layout and its warm palette into this site and the
Network lab, so the three sites looked the same. System Design Flows stays exactly as it is; each lab should be
recognisable on its own.

**Rejected.**

- Keeping one shared design file with a per-site accent colour: the sites would still look like one template.
- A top bar with a mega-menu: with 36 simulations the rail is faster to scan and keeps your place while you read.

## D2. Each site owns its copy of the theme mapping (2026-12-11)

**What.** `js/theme.js` keeps the mapping that recolours the simulations' drawings for light and dark, but the
neutral hue and chroma are now this site's own (`NEUTRAL` at the top of the mapping). `css/themed.css` is
regenerated from it with `node tools/theme-css.js`.

**Why.** The neutrals decide most of a page's mood. With one copy shared between sites, every drawing in every lab
came out in the same warm paper tone.

**Rejected.** A shared library across the three repos: they are separate static sites on GitHub Pages with no
build step, and a shared file would make every change to one site risk the others.
