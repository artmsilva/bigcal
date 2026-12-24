# Notes for coding agents

Bigcal is a zoomable wall calendar: Lit and Canvas 2D in the browser, a small Node server, packaged as a Home Assistant app. [README.md](README.md) explains what it does and how it is laid out.

## Commands

```bash
npm install
npm run typecheck
npm test
npm run build
npm run site
npm run e2e
```

- The browser tests run what is in `dist`, `dist-server` and `dist-site`, so build first.
- One browser test: `npm run e2e -- -g "part of its name"`.
- `npm run perf` draws 10,000 blocks. Run it after changing `src/layout` or `src/render`.

## Rules the code relies on

- `src/core` and `src/layout` have no browser code. The server draws e-ink images with them and with `src/render`.
- A date is a whole-day number with no timezone. A timed block's local time and zone are the truth, and its UTC times are worked out from them.
- Both layouts give a year the same space (`src/layout/geometry.ts`). Changing one means changing the other.
- Take the zoom where they swap from `macroLimit(size)`, not from `MACRO_LIMIT`: small screens use a lower one.
- Colors, type and measures live in `src/design/tokens.ts`, and shared components in `src/design/components.css`. Use their names; a test fails on a color or typeface written anywhere else. A new component also needs an entry in `site/design-system/samples.ts`.
- All edits go through `store.commit`, which handles undo, saving and syncing. Start each IndexedDB write at once: chaining them loses the last edits when a page closes.
- Browser features that need HTTPS are missing at the home network address. Do not depend on them.

- The website's guide is made from sections of `README.md` and `homeassistant/DOCS.md`, found by heading. Renaming one means changing `site/guide.ts`; the build stops if a heading is missing.

## Security

- The network port and the sidebar port are separate. Only the sidebar port trusts Home Assistant's identity headers, and it only answers `172.30.32.2`.
- The server removes private layers before sending anything to a viewer. Hiding them in the browser is not enough.
- The network port listens on IPv4 only, on purpose. `homeassistant/config.yaml` and `server/main.ts` say why.
- Never commit calendar data, passcodes, home addresses, `.env` files or build output.

## Checking a change

- Look at interface changes in light and dark, at 320, 393 and 768 pixels wide as well as on a desktop. A finger pans, so nothing may need dragging or a keyboard.
- Add a test for each bug fixed.

## Releasing

Every push to `main` is tested. A push with a new version in `package.json` is also published, and Home Assistant then offers it to everyone who has the app.

1. Describe the change in `CHANGELOG.md`, in words for people who use the calendar.
2. Run `npm version patch --no-git-tag-version`, then `npm run package`. This updates `homeassistant/config.yaml` and `homeassistant/CHANGELOG.md`; do not edit those copies by hand.
3. Commit and push to `main`.
