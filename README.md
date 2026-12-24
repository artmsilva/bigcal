# Bigcal

A wall calendar you can zoom, from the whole year down to the hour. Drag to plan, on any device at home. It stores its data on your own devices and, if you run the server, on your own Home Assistant.

## Run it

You need Node 22.13 or newer.

```bash
npm install
npm run build
BIGCAL_PASSCODE="something only you know" npm start
```

Open `http://localhost:8377`, or this computer's address from another device at home. Anyone on the network can look; editing takes the passcode, once per device. Without the server (`npm run dev`), the board is kept in that browser only.

## Install it on Home Assistant

**Not ready to install from this repository yet.** Home Assistant needs the built files in `homeassistant/app`, and they are not kept here. `npm run package` makes them. To publish, commit them with `git add -f homeassistant/app`.

Once they are in the repository:

1. In Home Assistant, go to **Settings → Apps → App store → ⋮ → Repositories** and add this repository's address. It must be public.
2. Install **Bigcal**. The first install downloads about 100 MB.
3. Follow [homeassistant/DOCS.md](homeassistant/DOCS.md), which also covers wall screens, TRMNL and backups.

To publish a change: raise `version` in `package.json`, run `npm run package`, and commit `homeassistant/`, with `git add -f` for its `app` folder.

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
| `src/render` | The three levels of detail and the themes |
| `src/interact`, `src/ui`, `src/command` | Dragging, Lit components, the command palette |
| `src/store`, `src/sync` | Local storage, undo, `.ics`, syncing |
| `server`, `homeassistant` | The home server and its packaging |

A live Google or CalDAV connection would be another `SyncAdapter` (`src/sync/adapter.ts`).

## Limits

- Editing a repeating block changes every repeat.
- Exported `.ics` files name timezones but do not define them. Google, Apple and Outlook recognise the names; stricter programs may not.
- A backup file does not include attached files. Home Assistant's own backups do.

## Tests

```bash
npm run typecheck && npm test && npm run build && npm run e2e
```

`npm run perf` measures drawing speed with 10,000 blocks. Licenses of included projects are in [THIRD-PARTY.md](THIRD-PARTY.md).
