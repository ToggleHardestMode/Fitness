// The app opens from the copy saved on this device. A newer version downloads quietly, then waits here for a tap,
// so files from two versions never mix and nothing reloads while a set is being typed.
export function watchForUpdates({ nav = navigator, doc = document, reload = () => location.reload() } = {}) {
  const workers = nav.serviceWorker;
  let tapped = false;
  workers.addEventListener('controllerchange', () => { if (tapped) reload(); });
  function offer(registration) {
    if (!workers.controller || doc.querySelector('#update-ready')) return; // A first visit is not an update.
    const button = doc.createElement('button');
    button.type = 'button';
    button.id = 'update-ready';
    button.className = 'update-ready';
    button.textContent = 'Update ready. Save what you’re typing, then tap here.';
    button.addEventListener('click', () => {
      tapped = true;
      if (registration.waiting) registration.waiting.postMessage('activate');
      else reload(); // Another window already switched.
    });
    doc.querySelector('.preview-banner').after(button);
  }
  return workers.register('./sw.js').then(registration => {
    const check = () => { if (registration.waiting) offer(registration); };
    const follow = () => registration.installing?.addEventListener('statechange', check);
    check();
    follow(); // The download may have started before this page could listen.
    registration.addEventListener('updatefound', follow);
    // An app left open for days still hears about updates.
    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) return;
      check();
      registration.update().catch(() => {});
    });
  }).catch(() => {});
}
