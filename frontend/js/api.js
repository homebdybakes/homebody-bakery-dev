import { State, saveState } from './state.js';
import { showLoading, customAlert } from './ui.js';

let _clientId = null;
let _proxyDisabledUntil = 0;

export function getClientId() {
  if (_clientId) return _clientId;
  _clientId = sessionStorage.getItem('ahb_client_id');
  if (!_clientId) {
    _clientId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem('ahb_client_id', _clientId);
  }
  return _clientId;
}

export function getBakeryConfig() {
  return (typeof window !== 'undefined' && window.BAKERY_CONFIG) || {
    APP_ENV: 'Prod',
    GAS_URL: '',
    ROOT_FOLDER_ID: ''
  };
}

export function isStaticHost() {
  const host = (typeof window !== 'undefined' && window.location?.hostname) || '';
  return !host || host.endsWith('.github.io') || window.location.protocol === 'file:';
}

export function canUseProxyServer() {
  if (isStaticHost()) return false;
  return Date.now() > _proxyDisabledUntil;
}

function applyEnvBanner(env) {
  State.env = env || 'Prod';
  const cachedEnv = sessionStorage.getItem('ahb_active_env');
  if (cachedEnv && cachedEnv !== State.env) {
    sessionStorage.removeItem('ahb_shop');
    sessionStorage.removeItem('ahb_products');
    State.shop = null;
    State.products = [];
  }
  sessionStorage.setItem('ahb_active_env', State.env);
  const banner = document.getElementById('devEnvBanner');
  if (banner) {
    banner.classList.toggle('hidden', State.env !== 'Dev');
  }
}

let appEnvPromise = null;
export async function getAppEnv() {
  if (!appEnvPromise) {
    const cfg = getBakeryConfig();
    if (!canUseProxyServer()) {
      applyEnvBanner(cfg.APP_ENV || 'Prod');
      appEnvPromise = Promise.resolve(State.env);
      return appEnvPromise;
    }
    appEnvPromise = fetch('/api/env')
      .then((res) => (res.ok ? res.json() : { env: cfg.APP_ENV || 'Prod' }))
      .then((data) => {
        applyEnvBanner(data.env || cfg.APP_ENV || 'Prod');
        return State.env;
      })
      .catch(() => {
        _proxyDisabledUntil = Date.now() + 15000;
        applyEnvBanner(cfg.APP_ENV || 'Prod');
        return State.env;
      });
  }
  return appEnvPromise;
}

async function postDirectToGas(body) {
  const cfg = getBakeryConfig();
  if (!cfg.GAS_URL || !cfg.GAS_URL.startsWith('http')) {
    throw new Error('Google Apps Script URL is not configured in backend/config.js.');
  }
  const outbound = { ...body };
  if (!outbound.rootFolderId && cfg.ROOT_FOLDER_ID) {
    outbound.rootFolderId = cfg.ROOT_FOLDER_ID;
  }

  const res = await fetch(cfg.GAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(outbound),
    redirect: 'follow'
  });

  const text = await res.text();
  try {
    return { status: res.status, json: JSON.parse(text) };
  } catch (err) {
    if (text.trim().startsWith('<')) {
      throw new Error('Google Apps Script returned an HTML page instead of JSON. Please check Web App deployment permissions.');
    }
    throw new Error('Failed to parse response from Google Apps Script: ' + err.message);
  }
}

async function postHybrid(body, proxyEndpoint = '/api/gas') {
  if (canUseProxyServer()) {
    try {
      const res = await fetch(proxyEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Id': getClientId()
        },
        body: JSON.stringify(body)
      });
      if (res.status === 404 || res.status === 405 || res.status >= 502) {
        _proxyDisabledUntil = Date.now() + 15000;
        return await postDirectToGas(body);
      }
      const text = await res.text();
      return { status: res.status, json: JSON.parse(text) };
    } catch {
      _proxyDisabledUntil = Date.now() + 15000;
      return await postDirectToGas(body);
    }
  }
  return await postDirectToGas(body);
}

export async function apiCall(action, payload = {}, skipLoading = false) {
  if (!skipLoading) showLoading(true);
  try {
    const body = { action, ...payload };
    delete body._silent;
    if (State.adminToken && action.startsWith('ADMIN_')) {
      body.token = State.adminToken;
    }

    const { status, json } = await postHybrid(body, '/api/gas');

    if (!json.success) {
      if (json.isAuthError || status === 401) {
        localStorage.removeItem('ahb_adminSessionToken');
        State.adminToken = null;
        if (window.Router && State.currentView.startsWith('admin_')) {
          window.Router.navigate('admin_login');
        }
      }
      throw new Error(json.message || 'Request failed');
    }
    return json.data;
  } catch (e) {
    if (!payload._silent) {
      customAlert(e.message || String(e));
    }
    throw e;
  } finally {
    if (!skipLoading) showLoading(false);
  }
}

export async function loadShopData(force = false) {
  await getAppEnv();
  if (!State.shop || force) {
    const data = await apiCall('INIT', force ? { forceRefresh: true } : {});
    if (data?.shop) State.shop = data.shop;
    if (Array.isArray(data?.products)) State.products = data.products;
    if (data?.env) applyEnvBanner(data.env);
    saveState();
  }
  return { shop: State.shop, products: State.products };
}

export async function adminLoginRequest(password) {
  const { json } = await postHybrid({ action: 'ADMIN_LOGIN', password }, '/api/admin/login');
  if (!json.success) {
    throw new Error(json.message || 'Invalid Admin Password');
  }
  return json;
}
