// ---------- "Working on it" display, shared by every view that takes a while ----------
// The spinning chip from the start-up screen, a message, and a progress bar when the number of
// items is known. The chip spins with a CSS (Cascading Style Sheets) transform, which the browser
// animates on its own, so it keeps turning even while the page is busy.
//
// Heavy work runs in slices (`sliced`) so the page can redraw between them: the progress bar moves,
// buttons still respond, and the user can switch to another tab while it finishes.

const SLICE_MS = 30; // work for about 30 ms, then let the browser draw a frame

export function loadingHtml(message, { done = null, total = null, compact = false } = {}) {
  const bar =
    total > 0
      ? '<div class="loading-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' +
        total +
        '" aria-valuenow="' +
        (done || 0) +
        '"><span style="width:' +
        Math.round((100 * (done || 0)) / total) +
        '%"></span></div><div class="loading-count" data-loading-count>' +
        (done || 0) +
        ' of ' +
        total +
        '</div>'
      : '';
  return (
    '<div class="loading-state' +
    (compact ? ' compact' : '') +
    '" role="status"><div class="loading-chip" aria-hidden="true"></div><div class="loading-text"><div>' +
    message +
    '</div>' +
    bar +
    '</div></div>'
  );
}

// A whole panel with a title and the loader, for views that have nothing to show until they finish.
export function loadingPanelHtml(title, message, progress = {}) {
  return '<div class="panel"><h2>' + title + '</h2>' + loadingHtml(message, progress) + '</div>';
}

// Moves the progress bar inside `root` without redrawing the rest.
export function updateLoading(root, done, total) {
  if (!root) return;
  const bar = root.querySelector('.loading-bar');
  if (!bar) return;
  bar.setAttribute('aria-valuemax', String(total));
  bar.setAttribute('aria-valuenow', String(done));
  bar.firstElementChild.style.width = Math.round((100 * done) / total) + '%';
  const count = root.querySelector('[data-loading-count]');
  if (count) count.textContent = done + ' of ' + total;
}

// Resolves after the browser has drawn the next frame, so a loader set just before heavy work is
// on screen before that work starts.
export function afterPaint() {
  return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// Runs fn(item, index) for every item in slices of about 30 ms, letting the page redraw between
// slices. onProgress(done, total) is called after each slice.
export async function sliced(items, fn, onProgress) {
  let start = performance.now();
  for (let i = 0; i < items.length; i++) {
    fn(items[i], i);
    if (performance.now() - start > SLICE_MS && i < items.length - 1) {
      if (onProgress) onProgress(i + 1, items.length);
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  if (onProgress) onProgress(items.length, items.length);
}
