// Auto-Update Checker & Primary (AI Studio) -> Secondary (GitHub Pages) Failover Monitor

import { getBakeryConfig, isStaticHost } from './api.js';

let _currentVersion = null;
let _pollTimer = null;
let _healthTimer = null;
let _failCount = 0;
let _redirecting = false;
let _updateBannerShown = false;

const VERSION_POLL_MS = 60 * 1000;
const HEALTH_POLL_MS = 30 * 1000;
const HEALTH_TIMEOUT_MS = 6500;
const FAILOVER_THRESHOLD = 2;

function getSecondaryUrlWithRoute() {
  const cfg = getBakeryConfig();
  const base = cfg.SECONDARY_URL || '';
  if (!base) return '';
  try {
    const u = new URL(base);
    u.hash = window.location.hash || '#/';
    return u.toString();
  } catch {
    return base;
  }
}

export function redirectToSecondary() {
  if (_redirecting || isStaticHost()) return;
  const target = getSecondaryUrlWithRoute();
  if (!target) return;

  // Guard against infinite redirect loops within 30s
  try {
    const lastTs = Number(sessionStorage.getItem('ahb_failover_ts') || '0');
    if (Date.now() - lastTs < 30000) return;
    sessionStorage.setItem('ahb_failover_ts', String(Date.now()));
  } catch {}

  _redirecting = true;
  if (typeof window.__ahbMarkBooted === 'function') window.__ahbMarkBooted();
  window.location.replace(target);
}

function isUserActivelyEditing() {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (active.isContentEditable) return true;
  return Boolean(document.getElementById('editProductModal') || document.getElementById('editOrderModal') || document.getElementById('custEditOrderModal'));
}

function applyLatestUpdate() {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set('_v', String(Date.now()));
    window.location.replace(u.toString());
  } catch {
    window.location.reload();
  }
}

function showUpdateBanner() {
  if (_updateBannerShown) return;
  _updateBannerShown = true;
  const banner = document.createElement('div');
  banner.id = 'appUpdateBanner';
  banner.className = 'fixed bottom-16 left-1/2 -translate-x-1/2 z-[150] bg-stone-900 text-white dark:bg-amber-100 dark:text-stone-950 px-4 py-2.5 rounded-full shadow-xl border border-stone-700 dark:border-amber-300 flex items-center gap-3 text-xs font-bold';
  banner.innerHTML = `
    <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span> A newer version is live</span>
    <button type="button" id="ahbReloadNowBtn" class="px-2.5 py-1 rounded-full bg-amber-600 hover:bg-amber-500 text-white font-bold transition-colors">Update Now</button>
  `;
  document.body.appendChild(banner);
  banner.querySelector('#ahbReloadNowBtn')?.addEventListener('click', applyLatestUpdate);
}

async function checkForNewVersion() {
  if (_redirecting) return;
  try {
    const res = await fetch(`./version.json?_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const remoteVersion = String(data?.version || '').trim();
    if (!remoteVersion) return;

    if (!_currentVersion) {
      _currentVersion = remoteVersion;
      return;
    }

    if (remoteVersion !== _currentVersion) {
      // Auto-reload immediately if user is idle; otherwise show non-blocking update pill
      if (!isUserActivelyEditing()) {
        applyLatestUpdate();
      } else {
        showUpdateBanner();
      }
    }
  } catch {}
}

async function checkPrimaryHealth(simulateFailure = false) {
  if (_redirecting || isStaticHost()) return;
  if (simulateFailure) {
    _failCount += 1;
    if (_failCount >= FAILOVER_THRESHOLD) {
      redirectToSecondary();
    }
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/health?_t=${Date.now()}`, { cache: 'no-store', signal: controller.signal });
    if (!res.ok && res.status >= 500) {
      _failCount += 1;
    } else {
      _failCount = 0;
    }
  } catch {
    _failCount += 1;
  } finally {
    clearTimeout(timer);
  }

  if (_failCount >= FAILOVER_THRESHOLD) {
    redirectToSecondary();
  }
}

function maybeRunDevFailoverSimulation() {
  if (isStaticHost()) return;
  const cfg = getBakeryConfig();
  if (cfg.APP_ENV !== 'Dev') return;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('simulate_failover') !== '1') return;
    // Allow primary page to render visibly (~2.5s), then simulate 2 failed health probes
    setTimeout(() => {
      checkPrimaryHealth(true);
      setTimeout(() => checkPrimaryHealth(true), 700);
    }, 2500);
  } catch {}
}

export const VersionSync = {
  init() {
    checkForNewVersion();
    if (_pollTimer) clearInterval(_pollTimer);
    _pollTimer = setInterval(checkForNewVersion, VERSION_POLL_MS);

    if (!isStaticHost()) {
      maybeRunDevFailoverSimulation();
      if (_healthTimer) clearInterval(_healthTimer);
      _healthTimer = setInterval(() => checkPrimaryHealth(false), HEALTH_POLL_MS);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForNewVersion();
        if (!isStaticHost()) checkPrimaryHealth(false);
      }
    });
    window.addEventListener('focus', () => {
      checkForNewVersion();
    });
  },
  getCurrentVersion: () => _currentVersion
};
