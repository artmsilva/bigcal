import { css } from 'lit';

/** Controls shared by every panel. Colours come from the theme variables set on cal-app. */
export const controls = css`
  :host { font: 500 15px/1.4 "Barlow", system-ui, sans-serif; color: var(--ink); }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  h2 { font: 700 26px/1.05 "Barlow Condensed", sans-serif; margin: 0; }
  button, input, select, textarea { font: inherit; color: inherit; }
  button { background: none; border: 0; border-radius: 4px; padding: 7px 10px; cursor: pointer; white-space: nowrap; }
  button:hover:not(:disabled) { background: var(--weekend); }
  button:disabled { opacity: 0.4; cursor: default; }
  button.main { background: var(--ink); color: var(--sheet); }
  button.main:hover:not(:disabled) { background: var(--ink); opacity: 0.88; }
  button.edge { border: 1px solid var(--strong-rule); }
  button.danger { color: var(--now); }
  :focus-visible { outline: 3px solid var(--focus); outline-offset: 1px; }
  input:not([type="checkbox"], [type="color"], [type="file"]), select, textarea {
    width: 100%; background: var(--sheet); border: 1px solid var(--strong-rule); border-radius: 4px; padding: 7px 9px; min-width: 0;
  }
  textarea { resize: vertical; min-height: 72px; }
  input[type="checkbox"] { width: 17px; height: 17px; accent-color: var(--ink); margin: 0; flex: none; }
  label.field { display: grid; gap: 3px; font-size: 13.5px; color: var(--soft); }
  label.field > * { color: var(--ink); font-size: 15px; }
  /* iPhones zoom the whole page into any field with smaller text. */
  @media (pointer: coarse) { input, select, textarea, label.field > * { font-size: 16px !important; } }
  .row { display: flex; gap: 8px; align-items: center; }
  .grow { flex: 1; min-width: 0; }
  .soft { color: var(--soft); }
  .error { color: var(--now); }
  dialog { border: 0; border-radius: 8px; background: var(--sheet); color: var(--ink); padding: 0; box-shadow: 0 0 0 1px var(--strong-rule), 0 18px 50px rgb(8 20 30 / 0.35); max-width: calc(100vw - 24px); }
  dialog::backdrop { background: rgb(8 20 30 / 0.35); }
`;
