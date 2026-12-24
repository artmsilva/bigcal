import '../src/fonts';
import { sampleChanges } from '../src/store/sample';
import { AppState } from '../src/ui/app-state';
import { CalApp } from '../src/ui/cal-app';

try {
  const app = await AppState.start(true);
  // As if the plans had always been there, so Undo does not take them away.
  await app.store.applyRemote(sampleChanges(app.board.now.day, app.board.tz));
  const el = new CalApp();
  el.app = app;
  document.body.replaceChildren(el);
  await el.updateComplete;
  app.notify('Example plans. Change anything: it stays in this browser, and reloading starts again.');
  Object.assign(globalThis, { bigcal: { app, el } });
} catch (e) {
  console.error(e);
  document.body.textContent = 'The demo could not open storage in this browser. Private windows can cause this.';
}
