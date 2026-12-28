import { parseAll } from './engine/parser.js';
import { countNew, handsFromRecords, recordsFromText } from './engine/history.js';
import { createHistoryStore } from './render/historyStore.js';
import { groupByTournament } from './engine/grouping.js';
import { renderResults } from './render/results.js';
import { displayMode, currentRerender, setDisplayMode } from './state.js';
import { authEnabled, currentUser, login, logout, signup, startSession } from './auth/session.js';
import { renderAccount } from './render/account.js';
import { createCloudSync } from './render/cloudSync.js';
import { createResultCache } from './render/resultCache.js';
import { afterPaint, loadingHtml } from './render/loading.js';
import { installEquityEstimator, warmEstimates } from './render/rangeEquity.js';

// Shows the spinning chip in the results area and waits for it to be drawn, before slow work.
async function showWorking(message) {
  document.getElementById('results').innerHTML = '<div class="panel">' + loadingHtml(message) + '</div>';
  await afterPaint();
}

// ---------- Optional login ----------
// Hidden entirely when the build has no Cognito settings (see .env.example).
async function initAccount() {
  if (!authEnabled) return;
  const el = document.getElementById('account');
  const draw = error =>
    renderAccount(el, { user: currentUser(), error, onLogin: login, onSignup: signup, onLogout: logout });
  draw(await startSession({ onChange: () => draw(null) }));
  el.hidden = false;
}
const accountReady = initAccount();

// Once the range charts have loaded, the cheap-fold and call-below-price flags also check Hero's
// estimated equity at each fold and call, so redraw whatever is on screen with that check in place.
// The hands on screen, so the estimates can be worked out for them once the charts arrive.
let shownHands = null;
installEquityEstimator()
  .then(() => shownHands && warmEstimates(shownHands))
  .then(() => currentRerender && currentRerender());

// Draws the results for these hands, first working out the call estimates a slice at a time
// behind the spinning chip (render/rangeEquity.js warmEstimates), so drawing the stats doesn't freeze.
async function showResults(hands) {
  shownHands = hands;
  await warmEstimates(hands);
  renderResults(hands);
}

// ---------- Demo data ----------
// "Try it with demo data" (in the load panel and the empty results) shows a made-up history from
// engine/demoHands.js, so someone with no hands of their own can look around. It is never saved,
// and is loaded only when asked for, so it adds nothing to the page's first download.
document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-demo]');
  if (!btn) return;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Dealing demo hands…';
  try {
    await showWorking('Dealing about 2,600 demo hands…');
    const { demoHistoryText } = await import('./engine/demoHands.js');
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const hands = parseAll(demoHistoryText({ endDate: today }));
    await showResults(hands);
    const tournaments = groupByTournament(hands).length;
    collapseLoadPanel(
      `Demo: ${hands.length} made-up hands from ${tournaments} tournaments (not saved). ` +
        'Load your own hands to replace them.',
    );
  } catch (err) {
    showParseError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
});

// ---------- File upload / drag-drop (mobile-friendly input path) ----------
async function loadFilesIntoTextarea(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const texts = await Promise.all(files.map(f => f.text()));
  document.getElementById('hh-input').value = texts.join('\n\n');
  document.getElementById('analyze-btn').click();
}

document.getElementById('hh-file').addEventListener('change', e => {
  loadFilesIntoTextarea(e.target.files);
  e.target.value = '';
});

const taEl = document.getElementById('hh-input');
taEl.addEventListener('dragover', e => {
  e.preventDefault();
  taEl.classList.add('drag-over');
});
taEl.addEventListener('dragleave', () => {
  taEl.classList.remove('drag-over');
});
taEl.addEventListener('drop', e => {
  e.preventDefault();
  taEl.classList.remove('drag-over');
  loadFilesIntoTextarea(e.dataTransfer.files);
});

document.querySelectorAll('.unit-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.mode === displayMode) return;
    setDisplayMode(btn.dataset.mode);
    document.querySelectorAll('.unit-btn').forEach(b => b.classList.toggle('active', b === btn));
    if (currentRerender) currentRerender();
  });
});

// ---------- Analyze, with saved history ----------
// Every analyzed upload is saved in this browser (IndexedDB) and merged with what was saved
// before, so stats cover all your sessions. Hands are keyed by hand ID, so loading the same file
// twice changes nothing. The demo data is shown on its own and never saved.
const history = createHistoryStore();
// Cloud history (null unless the site is built with VITE_SYNC_API_URL and login is on).
const cloud = createCloudSync(history);
let cloudNote = '';
const resultsEl = document.getElementById('results');
const emptyResultsHtml = document.getElementById('empty-results').innerHTML;
const loadPanel = document.getElementById('load-panel');

function showParseError(message) {
  resultsEl.innerHTML =
    '<div class="panel"><div class="flag-note">Parsing error: ' +
    message +
    '. This format may differ slightly from what the parser expects — paste a small sample and we can adjust it.</div></div>';
}

document.getElementById('analyze-btn').addEventListener('click', async () => {
  const text = document.getElementById('hh-input').value.trim();
  if (!text) return;
  try {
    await showWorking('Reading your hands…');
    const records = recordsFromText(text);
    if (!records.length) {
      showParseError('no hands starting "CoinPoker Hand #" with a hand number were found');
      return;
    }
    const savedIds = new Set(await history.ids());
    // New hands, each once (a file can repeat a hand). A Set, not a search per hand: with thousands
    // of hands, searching the list for each one took millions of comparisons.
    const seen = new Set(savedIds);
    const fresh = records.filter(r => !seen.has(r.id) && seen.add(r.id));
    const added = countNew([...savedIds], records);
    await history.putMany(records);
    await showHistory(`${added} new hand${added === 1 ? '' : 's'} added. `);
    if (cloud && fresh.length) {
      cloud
        .pushRecords(fresh)
        .then(() => setCloudNote(' Synced to your account.'))
        .catch(() => setCloudNote(' Couldn’t sync to your account; it will retry next time you open the app.'));
    }
  } catch (e) {
    showParseError(e.message);
  }
});

async function showHistory(prefix = '') {
  const hands = handsFromRecords(await history.all());
  if (!hands.length) return false;
  await showResults(hands);
  const tournaments = groupByTournament(hands).length;
  const where = (await history.persistent()) ? 'saved in this browser' : 'kept for this visit only';
  collapseLoadPanel(
    prefix +
      `${hands.length} hand${hands.length === 1 ? '' : 's'} from ${tournaments} tournament` +
      `${tournaments === 1 ? '' : 's'}, ${where}.` +
      cloudNote,
  );
  clearHistoryBtn.hidden = false;
  return true;
}

// ---------- Collapsible load panel ----------
// After a successful analysis the load panel shrinks to a one-line summary, so the results get
// the page. The button reopens it to add more hands.
const loadSummary = document.getElementById('load-summary');
const loadBody = document.getElementById('load-body');
const loadToggle = document.getElementById('load-toggle');
const clearHistoryBtn = document.getElementById('clear-history');

function setLoadPanelOpen(open) {
  loadBody.hidden = !open;
  loadToggle.textContent = open ? 'Hide' : 'Add more hands';
  loadToggle.setAttribute('aria-expanded', String(open));
}

function collapseLoadPanel(summary) {
  document.getElementById('load-summary-text').textContent = summary;
  loadSummary.hidden = false;
  clearHistoryBtn.hidden = true;
  setLoadPanelOpen(false);
}

loadToggle.addEventListener('click', () => setLoadPanelOpen(loadBody.hidden));

clearHistoryBtn.addEventListener('click', async () => {
  const cloudCopy = cloud ? ' The copy in your account is kept.' : '';
  if (!window.confirm('Delete every hand saved in this browser? Your hand-history files are not affected.' + cloudCopy))
    return;
  await history.clear();
  await createResultCache('quality').clear(); // saved play-quality results for those hands
  resultsEl.innerHTML = emptyResultsHtml;
  loadSummary.hidden = true;
  setLoadPanelOpen(true);
});

function setCloudNote(note) {
  cloudNote = note;
  const el = document.getElementById('load-summary-text');
  if (!loadSummary.hidden && el.textContent)
    el.textContent = el.textContent.replace(/ (Synced|Couldn’t sync)[^]*$/, '') + note;
}

// Open straight into the saved history, if there is one. Signed in with cloud history on, first
// bring in anything saved from other devices.
(async () => {
  if (cloud) {
    await accountReady;
    try {
      if ((await cloud.pull()) === 'synced') cloudNote = ' Synced with your account.';
    } catch {
      cloudNote = ' Couldn’t reach your account; showing this browser’s history.';
    }
  }
  // The page opens on a loading animation (index.html). Wait for it to be drawn before the
  // hands are read, then show the history, or the empty start page if there isn't one.
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  const shown = await showHistory().catch(() => false);
  if (!shown) {
    resultsEl.innerHTML = emptyResultsHtml;
    setLoadPanelOpen(true);
  }
  loadPanel.hidden = false;
})();

// Save settings (quiz, review queue, targets, ranges) to the account when leaving the page.
if (cloud) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') cloud.pushSettings(true).catch(() => {});
  });
}
