// ---------- Login session (browser side effects) ----------
// Wraps oauth.js with the parts that touch the browser: redirects, storage and the
// token requests. Login is optional: when the Cognito settings aren't provided at
// build time, `authEnabled` is false and the app behaves exactly as it did before
// accounts existed.
//
// Tokens live in localStorage, so a login is shared by every tab and survives closing
// the browser. The ID and access tokens last 1 hour (infra/auth.tf); before they run
// out, the refresh token (valid 30 days) is swapped for new ones in the background, so
// you stay signed in until you sign out or don't visit for 30 days. The trade-off: a
// script injected into the page (XSS, cross-site scripting) could read the refresh
// token, where before it could only read 1-hour tokens. The site loads no third-party
// scripts and escapes everything it shows, which is what keeps that out.

import {
  buildAuthorizeUrl,
  buildLogoutUrl,
  buildRefreshRequestBody,
  buildTokenRequestBody,
  codeChallenge,
  decodeJwtPayload,
  isExpired,
  parseCallback,
  randomString,
} from './oauth.js';

const domain = import.meta.env.VITE_COGNITO_DOMAIN || '';
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID || '';

export const authEnabled = Boolean(domain && clientId);

const KEY_PENDING = 'auth.pending'; // sessionStorage: { state, verifier } while away at the login page
const KEY_TOKENS = 'auth.tokens'; // localStorage: { idToken, accessToken, refreshToken }

// Refresh this long before the tokens expire, so a request never goes out with a dying token.
const REFRESH_EARLY_SECONDS = 5 * 60;

// Must match one of the callback/logout URLs registered in infra/auth.tf exactly.
function redirectUri() {
  return window.location.origin + '/';
}

function readJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

function readTokens() {
  return readJson(localStorage, KEY_TOKENS);
}

function saveTokens(tokens) {
  localStorage.setItem(KEY_TOKENS, JSON.stringify(tokens));
}

function clearTokens() {
  localStorage.removeItem(KEY_TOKENS);
}

async function redirectToHostedPage(page) {
  // `state` ties the callback to this tab's request, so a callback URL crafted by
  // someone else (CSRF) is rejected instead of logging you into their account.
  const state = randomString();
  const verifier = randomString();
  sessionStorage.setItem(KEY_PENDING, JSON.stringify({ state, verifier }));
  const challenge = await codeChallenge(verifier);
  window.location.assign(buildAuthorizeUrl({ domain, clientId, redirectUri: redirectUri(), state, challenge, page }));
}

export function login() {
  return redirectToHostedPage('login');
}

export function signup() {
  return redirectToHostedPage('signup');
}

export function logout() {
  clearTokens();
  window.location.assign(buildLogoutUrl({ domain, clientId, logoutUri: redirectUri() }));
}

// The signed-in user, or null. Expired tokens that can't be refreshed are discarded here.
export function currentUser() {
  if (!authEnabled) return null;
  const tokens = readTokens();
  const claims = decodeJwtPayload(tokens?.idToken);
  if (isExpired(claims)) {
    // Keep a refresh token: the next refresh may still bring the session back.
    if (tokens && !tokens.refreshToken) clearTokens();
    return null;
  }
  return { email: claims.email || '', sub: claims.sub };
}

// Call once on page load. If the URL is Cognito's redirect back to us, finish the
// login and clean the code out of the address bar. Returns an error message to show,
// or null.
async function completeLoginIfRedirected() {
  const callback = parseCallback(window.location.search);
  if (!callback) return null;

  const pending = readJson(sessionStorage, KEY_PENDING);
  sessionStorage.removeItem(KEY_PENDING);
  window.history.replaceState(null, '', window.location.pathname);

  if (!pending || callback.state !== pending.state) return 'Sign-in failed: the login response did not match.';
  if (callback.error) return 'Sign-in failed: ' + callback.error;

  try {
    const res = await fetch(`https://${domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: buildTokenRequestBody({
        clientId,
        code: callback.code,
        redirectUri: redirectUri(),
        verifier: pending.verifier,
      }),
    });
    if (!res.ok) return 'Sign-in failed: the login server rejected the request.';
    const body = await res.json();
    saveTokens({ idToken: body.id_token, accessToken: body.access_token, refreshToken: body.refresh_token });
    return null;
  } catch {
    return 'Sign-in failed: could not reach the login server.';
  }
}

// Swaps the refresh token for new ID and access tokens when they are within a few
// minutes of expiring. Shared by every caller while a request is in flight.
let refreshing = null;
function refreshIfNeeded() {
  if (refreshing) return refreshing;
  const tokens = readTokens();
  if (!tokens?.refreshToken) return Promise.resolve();
  if (!isExpired(decodeJwtPayload(tokens.idToken), Date.now(), REFRESH_EARLY_SECONDS)) return Promise.resolve();
  refreshing = (async () => {
    try {
      const res = await fetch(`https://${domain}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: buildRefreshRequestBody({ clientId, refreshToken: tokens.refreshToken }),
      });
      // 400 means the refresh token was revoked (signed out elsewhere) or ran out: sign out here too.
      if (!res.ok) {
        if (res.status === 400) clearTokens();
        return;
      }
      const body = await res.json();
      saveTokens({
        idToken: body.id_token,
        accessToken: body.access_token,
        refreshToken: body.refresh_token || tokens.refreshToken,
      });
    } catch {
      // Offline: keep the refresh token and try again on the next timer or tab focus.
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// Call once on page load. Finishes a login redirect, refreshes stale tokens and keeps
// them fresh while the page is open. `onChange` runs whenever the signed-in user may
// have changed (a refresh failed, or another tab signed in or out), so the header can
// redraw. Returns an error message to show, or null.
export async function startSession({ onChange = () => {} } = {}) {
  if (!authEnabled) return null;
  // Tokens from before logins were shared between tabs; move them over once.
  const legacy = sessionStorage.getItem(KEY_TOKENS);
  if (legacy) {
    if (!localStorage.getItem(KEY_TOKENS)) localStorage.setItem(KEY_TOKENS, legacy);
    sessionStorage.removeItem(KEY_TOKENS);
  }

  const error = await completeLoginIfRedirected();
  await refreshIfNeeded();

  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    const exp = decodeJwtPayload(readTokens()?.idToken)?.exp;
    if (typeof exp !== 'number') return;
    const wait = Math.max(0, (exp - REFRESH_EARLY_SECONDS) * 1000 - Date.now());
    timer = setTimeout(update, wait);
  };
  const update = async () => {
    const before = currentUser()?.sub;
    await refreshIfNeeded();
    schedule();
    if (currentUser()?.sub !== before) onChange();
  };
  schedule();
  // Timers pause while a laptop sleeps, so check again when the tab comes back into view.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') update();
  });
  // Another tab signed in, signed out or refreshed.
  window.addEventListener('storage', e => {
    if (e.key === KEY_TOKENS) {
      schedule();
      onChange();
    }
  });
  return error;
}

// The access token for calling our own APIs (the AI chat), or null when not signed in or expired.
// API Gateway verifies its signature server-side; the browser only checks it hasn't expired.
export function accessToken() {
  if (!authEnabled) return null;
  const token = readTokens()?.accessToken;
  if (!token || isExpired(decodeJwtPayload(token))) return null;
  return token;
}
