# Bigcal

A wall calendar you can zoom, from the whole year down to the hour. Drag to plan, on any device at home. It stores its data on your own devices and, if you run the server, on your own Home Assistant.

**[Website](https://artmsilva.github.io/bigcal/)**, **[Try it in your browser](https://artmsilva.github.io/bigcal/demo.html)**, **[Guide](https://artmsilva.github.io/bigcal/guide.html)**

![The year view: a strip for each month, with a lane for each layer](docs/year.png)

| Month | Hours |
|---|---|
| ![A month grid with trips, sprints and appointments](docs/month.png) | ![Days side by side, hour by hour](docs/hours.png) |

| Phone | E-ink screen |
|---|---|
| <img src="docs/phone.png" width="260" alt="The month view on a phone"> | <img src="docs/eink.png" width="520" alt="The month as a black and white image for a TRMNL screen"> |

The plans shown are the built-in examples.

## Run it

You need Node 22.13 or newer.

```bash
git clone https://github.com/artmsilva/bigcal
cd bigcal
npm install
npm run build
BIGCAL_PASSCODE="something only you know" npm start
```

Open `http://localhost:8377`, or this computer's address from another device at home. Anyone on the network can look; editing takes the passcode, once per device. Without the server (`npm run dev`), the board is kept in that browser only.

## Install it on Home Assistant

1. In Home Assistant, go to **Settings → Apps → App store → ⋮ → Repositories** and add `https://github.com/artmsilva/bigcal`.
2. Install **Bigcal**. The first install downloads about 100 MB.
3. Follow [homeassistant/DOCS.md](homeassistant/DOCS.md), which also covers wall screens, TRMNL and backups.

## Release a change

Describe it in [CHANGELOG.md](CHANGELOG.md), raise the version with `npm version patch --no-git-tag-version`, run `npm run package` so the files in `homeassistant` match, and push to `main`. GitHub then tests it, builds the image for ARM and Intel, and publishes it to `ghcr.io/artmsilva/bigcal`. Home Assistant offers the update once it next checks. Pushes that keep the version are only tested.

## Use it

| Do this | To |
|---|---|
| Scroll, or drag with Space held | Move around |
| Ctrl or ⌘ and scroll, or pinch | Zoom |
| Drag across empty days or hours | Add a block |
| Drag a block, or its edge | Move or resize it; in the year view, also change its layer |
| Alt or ⌥ and drag | Duplicate |
| Ctrl or ⌘ K | Add, find, go to a date, or run any command |
| `1` `2` `3` `0` | Year, month, hours, 100% |
| `T` `L` | Today, layers |
| Arrow keys, Enter, Delete | Select, open, delete |
| Shift and arrows | Move the selected block |

On a phone, one finger moves, two zoom, and a tap opens details.

In **Add or find**, type things like `Lisbon trip 12-19 Mar #travel`, `Dentist Tue 3pm 45m` or `Oct 2027`. Importing and exporting `.ics` files, backups, themes and frames are there too.

## E-ink images without a server

```bash
npm run snapshot -- --data backup.json --view month --out trmnl.png --every 15m
```

`backup.json` comes from **Save a backup** in Add or find.

## How it works

- **Two layouts, one map of time.** Below 25% zoom, months are strips with a lane per layer; above it, month grids; above 100%, hours. A year takes the same space in both, and the date under your cursor stays put when they swap.
- **Lanes** (`src/layout/pack.ts`): earliest first, longest first, lowest free lane, keeping a block's lane from one week to the next. When space runs out, one-off and longer plans win, and a `+N` lists the rest.
- **Dates** are whole-day numbers with no timezone. Timed blocks keep their local time and zone, and UTC is worked out from those, so clock changes never move the grid.
- **Every browser has a full copy** in IndexedDB and works offline. Changes go to the server field by field. If two devices change the same field, the first to arrive is kept and the other can be restored from **Sharing and access**.

| Folder | Contents |
|---|---|
| `src/core`, `src/layout` | Dates, zoom, packing and geometry, with no browser code |
| `src/design` | Colors, type and components shared by the app, e-ink images and website |
| `src/render` | The three levels of detail and the themes |
| `src/interact`, `src/ui`, `src/command` | Dragging, Lit components, the command palette |
| `src/store`, `src/sync` | Local storage, undo, `.ics`, syncing |
| `site` | The website, demo and guide |
| `server`, `homeassistant` | The home server and its packaging |

A live Google or CalDAV connection would be another `SyncAdapter` (`src/sync/adapter.ts`).

## Limits

- Editing a repeating block changes every repeat.
- Exported `.ics` files name timezones but do not define them. Google, Apple and Outlook recognise the names; stricter programs may not.
- A backup file does not include attached files. Home Assistant's own backups do.

## Website

`site` holds the project's website. `npm run site` builds it into `dist-site`: the front page, which draws the real calendar as you scroll, a demo, the [design system](https://artmsilva.github.io/bigcal/design-system/), and a guide made from this file and [homeassistant/DOCS.md](homeassistant/DOCS.md). Every push to `main` that passes its tests publishes it to <https://artmsilva.github.io/bigcal/>.

## Tests

```bash
npm run typecheck && npm test && npm run build && npm run site && npm run e2e
```

`npm run perf` measures drawing speed with 10,000 blocks. `npm run screenshots` redraws the pictures above after a build.

Notes for coding agents are in [AGENTS.md](AGENTS.md), and the people behind the project in [CONTRIBUTORS.md](CONTRIBUTORS.md). Bigcal is under the [MIT license](LICENSE); licenses of included projects are in [THIRD-PARTY.md](THIRD-PARTY.md).
