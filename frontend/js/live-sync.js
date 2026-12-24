import { State, saveState } from './state.js';
import { getClientId, isStaticHost } from './api.js';

let ws = null;
let reconnectTimer = null;
let reconnectDelay = 1500;
let bc = null;
const listeners = new Set();

function notifyListeners(msg) {
  for (const fn of listeners) {
    try { fn(msg); } catch (e) { console.error('[LiveSync error]', e); }
  }
}

function updatePresenceBadge(count, visible) {
  const pill = document.getElementById('livePresenceBadge');
  if (!pill) return;
  const shouldShow = Boolean(visible && State.adminToken && State.currentView === 'admin_dashboard');
  pill.classList.toggle('hidden', !shouldShow);
  const label = pill.querySelector('[data-live-count]');
  if (label) label.textContent = `${Math.max(1, Number(count) || 1)} Live`;
}

function sendFrame(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }
}

function connect() {
  if (isStaticHost() || typeof WebSocket === 'undefined') return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${window.location.host}`;
  try {
    ws = new WebSocket(url);
  } catch {
    return;
  }

  ws.addEventListener('open', () => {
    reconnectDelay = 1500;
    sendFrame({
      type: 'presence:join',
      clientId: getClientId(),
      role: State.adminToken ? 'admin' : 'public',
      token: State.adminToken || null,
      view: State.currentView
    });
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === 'presence:ack') {
      updatePresenceBadge(msg.count, msg.isAdmin);
      return;
    }
    if (msg.type === 'presence:update') {
      updatePresenceBadge(msg.count, true);
      return;
    }

    if (msg.type === 'delta:shop' && msg.shop) {
      State.shop = msg.shop;
      saveState();
    } else if (msg.type === 'delta:products' && Array.isArray(msg.products)) {
      State.products = msg.products;
      saveState();
    }

    notifyListeners(msg);
  });

  ws.addEventListener('close', () => {
    ws = null;
    updatePresenceBadge(0, false);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 1.6, 20000);
      connect();
    }, reconnectDelay);
  });

  ws.addEventListener('error', () => {
    try { ws?.close(); } catch {}
  });
}

export const LiveSync = {
  init() {
    if (typeof BroadcastChannel !== 'undefined' && !bc) {
      bc = new BroadcastChannel('alicia_ho_bakery_sync');
      bc.onmessage = (ev) => {
        if (ev.data && ev.data.sender !== getClientId()) {
          notifyListeners(ev.data);
        }
      };
    }
    if (!isStaticHost()) {
      connect();
      window.addEventListener('beforeunload', () => {
        try {
          navigator.sendBeacon(
            '/api/presence/leave',
            new Blob([JSON.stringify({ clientId: getClientId() })], { type: 'application/json' })
          );
        } catch {}
      });
    }
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  refreshAuth() {
    if (isStaticHost()) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      sendFrame({
        type: 'presence:join',
        clientId: getClientId(),
        role: State.adminToken ? 'admin' : 'public',
        token: State.adminToken || null,
        view: State.currentView
      });
    } else {
      connect();
    }
    if (!State.adminToken) updatePresenceBadge(0, false);
  },
  setView(view) {
    State.currentView = view;
    if (isStaticHost()) return;
    sendFrame({ type: 'presence:view', view });
    if (view !== 'admin_dashboard') {
      updatePresenceBadge(0, false);
    } else if (ws && ws.readyState === WebSocket.OPEN && State.adminToken) {
      sendFrame({
        type: 'presence:join',
        clientId: getClientId(),
        role: 'admin',
        token: State.adminToken,
        view
      });
    }
  }
};
