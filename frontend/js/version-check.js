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
    u.searchParams.set('from', 'primary');
    u.searchParams.set('t', String(Date.now()));
    u.hash = window.location.hash || '#/';
    return u.toString();
  } catch {
    return base;
  }
}

export function redirectToSecondary(reason = '') {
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

  const overlay = document.createElement('div');
  overlay.className = 'fixed inset-0 z-[200] flex items-center justify-center bg-bakery-cream/95 dark:bg-stone-950/95 p-6 text-center';
  overlay.innerHTML = `
    <div class="bg-white dark:bg-stone-900 border border-amber-300 dark:border-amber-800 rounded-2xl p-6 shadow-2xl max-w-sm w-full space-y-3">
      <div class="w-10 h-10 mx-auto rounded-full border-2 border-amber-700 border-t-transparent animate-spin"></div>
      <h2 class="font-display font-bold text-lg text-stone-900 dark:text-white">Switching to backup site</h2>
      <p class="text-xs text-stone-600 dark:text-stone-400">${reason ? reason : 'The primary site is temporarily unresponsive. Redirecting you automatically to our backup site...'}</p>
      <a href="${target}" class="inline-block text-xs font-bold text-amber-700 dark:text-amber-400 underline">Click here if not redirected</a>
    </div>
  `;
  document.body.appendChild(overlay);
  setTimeout(() => {
    window.location.replace(target);
  }, 600);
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

async function checkPrimaryHealth() {
  if (_redirecting || isStaticHost()) return;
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
    redirectToSecondary('The primary site stopped responding. Redirecting you to our GitHub Pages backup site...');
  }
}

function renderSecondaryNoticeIfNeeded() {
  if (!isStaticHost()) return;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') !== 'primary') return;
    const cfg = getBakeryConfig();
    const primaryUrl = cfg.PRIMARY_URL || '';

    const bar = document.createElement('div');
    bar.id = 'secondaryFailoverNotice';
    bar.className = 'bg-stone-900 text-stone-100 text-xs px-3 py-1.5 flex flex-wrap items-center justify-center gap-2 border-b border-stone-700';
    bar.innerHTML = `
      <span><i class="fas fa-shield-halved text-amber-400 mr-1"></i> You are viewing the backup site because the primary site was unresponsive.</span>
      ${primaryUrl ? `<a href="${primaryUrl}" class="underline font-bold text-amber-300 hover:text-amber-200">Try primary site</a>` : ''}
      <button type="button" id="dismissBackupNotice" class="ml-1 text-stone-400 hover:text-white font-bold px-1">&times;</button>
    `;
    document.body.prepend(bar);
    bar.querySelector('#dismissBackupNotice')?.addEventListener('click', () => bar.remove());
  } catch {}
}

export const VersionSync = {
  init() {
    renderSecondaryNoticeIfNeeded();
    checkForNewVersion();
    if (_pollTimer) clearInterval(_pollTimer);
    _pollTimer = setInterval(checkForNewVersion, VERSION_POLL_MS);

    if (!isStaticHost()) {
      if (_healthTimer) clearInterval(_healthTimer);
      _healthTimer = setInterval(checkPrimaryHealth, HEALTH_POLL_MS);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForNewVersion();
        if (!isStaticHost()) checkPrimaryHealth();
      }
    });
    window.addEventListener('focus', () => {
      checkForNewVersion();
    });
  },
  getCurrentVersion: () => _currentVersion
};
