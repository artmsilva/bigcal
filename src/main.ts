import './fonts';
import { AppState } from './ui/app-state';
import { CalApp } from './ui/cal-app';

try {
  const app = await AppState.start();
  const el = new CalApp();
  el.app = app;
  document.body.replaceChildren(el);
  // Lets the end-to-end tests ask where things are on the canvas.
  Object.assign(globalThis, { bigcal: { app, el } });
} catch (e) {
  console.error(e);
  document.body.textContent = 'The calendar could not open its storage in this browser. Private windows and full disks can cause this.';
}
