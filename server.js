import express from 'express';
import cors from 'cors';
import compression from 'compression';
import bodyParser from 'body-parser';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import vm from 'vm';
import crypto from 'crypto';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SERVER_BOOT_TS = new Date().toISOString();

// =========================================================
// MTIME-CACHED CONFIG LOADER (backend/config.js)
// =========================================================
let _cachedConfig = null;
let _cachedConfigMtime = 0;

function getConfig() {
  try {
    const configPath = path.join(__dirname, 'backend', 'config.js');
    if (fs.existsSync(configPath)) {
      const stat = fs.statSync(configPath);
      if (_cachedConfig && stat.mtimeMs === _cachedConfigMtime) return _cachedConfig;
      const configContent = fs.readFileSync(configPath, 'utf8');
      const script = new vm.Script(configContent + '\n;({GAS_URL, APP_ENV, APP_VERSION, ROOT_FOLDER_ID, PRIMARY_URL, SECONDARY_URL})');
      const result = script.runInNewContext({});
      _cachedConfig = {
        GAS_URL: result.GAS_URL,
        APP_ENV: result.APP_ENV || 'Prod',
        APP_VERSION: result.APP_VERSION || '1.0.0',
        ROOT_FOLDER_ID: result.ROOT_FOLDER_ID,
        PRIMARY_URL: result.PRIMARY_URL || '',
        SECONDARY_URL: result.SECONDARY_URL || ''
      };
      _cachedConfigMtime = stat.mtimeMs;
      return _cachedConfig;
    }
  } catch (e) {
    console.error('Could not load backend/config.js', e);
  }
  return { GAS_URL: null, APP_ENV: 'Prod', APP_VERSION: '1.0.0', ROOT_FOLDER_ID: null, PRIMARY_URL: '', SECONDARY_URL: '' };
}

// Stable content hash of deployed frontend + config: changes only when code changes,
// never on Cloud Run cold starts / restarts (prevents needless client reloads).
let _contentHash = null;
function computeContentHash() {
  if (_contentHash) return _contentHash;
  const hash = crypto.createHash('sha1');
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        hash.update(path.relative(__dirname, full));
        try { hash.update(fs.readFileSync(full)); } catch {}
      }
    }
  };
  walk(path.join(__dirname, 'frontend'));
  try { hash.update(fs.readFileSync(path.join(__dirname, 'backend', 'config.js'))); } catch {}
  _contentHash = hash.digest('hex').slice(0, 12);
  return _contentHash;
}

function getBuildVersionInfo() {
  const cfg = getConfig();
  try {
    const vPath = path.join(__dirname, 'frontend', 'version.json');
    if (fs.existsSync(vPath)) {
      const parsed = JSON.parse(fs.readFileSync(vPath, 'utf8'));
      if (parsed?.version) {
        return {
          version: String(parsed.version),
          env: cfg.APP_ENV,
          deployedAt: parsed.deployedAt || SERVER_BOOT_TS,
          source: 'ai-studio'
        };
      }
    }
  } catch {}
  return {
    version: `${cfg.APP_VERSION}-${computeContentHash()}`,
    env: cfg.APP_ENV,
    deployedAt: SERVER_BOOT_TS,
    source: 'ai-studio'
  };
}

// =========================================================
// TTL STATE CACHE + IN-FLIGHT READ DEDUPLICATION
// =========================================================
class StateCache {
  constructor() {
    this._map = new Map();
  }
  get(key) {
    const entry = this._map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this._map.delete(key);
      return undefined;
    }
    return entry.value;
  }
  set(key, value, ttlMs = 45000) {
    this._map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
  delete(key) {
    this._map.delete(key);
  }
  clear() {
    this._map.clear();
  }
  size() {
    return this._map.size;
  }
}

const stateCache = new StateCache();
const inFlightReads = new Map();
const verifiedTokenCache = new StateCache();
const pendingOrderMutations = []; // Array<{ id, apply(orders) }>

// =========================================================
// FIFO ASYNC WRITE QUEUE (Prevents GAS LockService Contention)
// =========================================================
class AsyncFifoQueue {
  constructor() {
    this._queue = [];
    this._running = false;
    this._drainWaiters = [];
  }
  get pendingCount() {
    return this._queue.length + (this._running ? 1 : 0);
  }
  enqueue(taskFn) {
    return new Promise((resolve, reject) => {
      this._queue.push({ taskFn, resolve, reject });
      this._pump();
    });
  }
  async _pump() {
    if (this._running) return;
    this._running = true;
    while (this._queue.length > 0) {
      const item = this._queue.shift();
      try {
        const res = await item.taskFn();
        item.resolve(res);
      } catch (err) {
        item.reject(err);
      }
    }
    this._running = false;
    while (this._drainWaiters.length > 0) {
      this._drainWaiters.shift()();
    }
  }
  drain() {
    if (!this._running && this._queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this._drainWaiters.push(resolve));
  }
}

const gasWriteQueue = new AsyncFifoQueue();

// =========================================================
// LOGIN RATE LIMITER
// =========================================================
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 20;

function checkLoginRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return { allowed: true };
  }
  rec.count += 1;
  if (rec.count > LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((rec.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

function resetLoginRateLimit(ip) {
  loginAttempts.delete(ip);
}

// =========================================================
// GOOGLE APPS SCRIPT FETCH HELPER (302 Redirects + Retries)
// =========================================================
async function fetchGAS(url, options, retries = 2, timeoutMs = 60000) {
  let lastError = null;
  for (let i = 0; i <= retries; i++) {
    let timer = null;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);

      let res = await fetch(url, { ...options, redirect: 'manual', signal: controller.signal });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        try { await res.arrayBuffer(); } catch {}
        clearTimeout(timer);
        timer = null;

        if (location) {
          const redirectController = new AbortController();
          const redirectTimer = setTimeout(() => redirectController.abort(), timeoutMs);
          try {
            res = await fetch(location, { method: 'GET', redirect: 'follow', signal: redirectController.signal });
          } finally {
            clearTimeout(redirectTimer);
          }
        }
      } else {
        clearTimeout(timer);
        timer = null;
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html') && i < retries) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      return res;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      throw err;
    }
  }
  if (lastError) throw lastError;
}

async function callGasJson(payload, retries = 2, timeoutMs = 60000) {
  const { GAS_URL, APP_ENV, ROOT_FOLDER_ID } = getConfig();
  if (!GAS_URL || !GAS_URL.startsWith('http')) {
    throw new Error(`Invalid GAS_URL for environment '${APP_ENV}'. Check backend/config.js.`);
  }

  const outbound = { ...payload };
  if (!outbound.rootFolderId && ROOT_FOLDER_ID) {
    outbound.rootFolderId = ROOT_FOLDER_ID;
  }

  const response = await fetchGAS(GAS_URL, {
    method: 'POST',
    body: JSON.stringify(outbound),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }
  }, retries, timeoutMs);

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    if (text.trim().startsWith('<')) {
      throw new Error("Google Apps Script returned HTML instead of JSON. Ensure Web App is deployed with 'Execute as: Me' and 'Access: Anyone'.");
    }
    throw new Error('Failed to parse Apps Script response: ' + e.message);
  }
}

async function verifyAdminCreds(token, password) {
  const key = token ? `tok:${token}` : (password ? `pwd:${password}` : null);
  if (!key) return false;
  if (verifiedTokenCache.get(key) === true) return true;
  try {
    const res = await callGasJson({ action: 'VERIFY_ADMIN_TOKEN', token, password }, 1, 15000);
    if (res && res.success) {
      verifiedTokenCache.set(key, true, 60000);
      return true;
    }
  } catch {}
  return false;
}

function patchCachedOrder(orderId, patchFn) {
  const { APP_ENV } = getConfig();
  const cached = stateCache.get(`ADMIN_GET_ORDERS:${APP_ENV}`);
  if (cached && cached.success && Array.isArray(cached.data)) {
    const target = cached.data.find((o) => o.orderId === orderId);
    if (target) patchFn(target, cached.data);
  }
}

// =========================================================
// EXPRESS APP & SECURITY ALLOWLIST
// =========================================================
const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(compression({ threshold: 512 }));
app.use(bodyParser.json({ limit: '50mb' }));

// Static assets strictly scoped to frontend/ + public backend/config.js
// Use no-cache so browsers always revalidate immediately after new deployments
app.use('/css', express.static(path.join(__dirname, 'frontend', 'css'), { maxAge: 0, etag: true, lastModified: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use('/js', express.static(path.join(__dirname, 'frontend', 'js'), { maxAge: 0, etag: true, lastModified: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use('/assets', express.static(path.join(__dirname, 'frontend', 'assets'), { maxAge: 0, etag: true, lastModified: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use('/assets', express.static(path.join(__dirname, 'public', 'assets'), { maxAge: 0, etag: true, lastModified: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.get('/version.json', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.json(getBuildVersionInfo());
});
app.get('/backend/config.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.sendFile(path.join(__dirname, 'backend', 'config.js'));
});

// =========================================================
// WEBSOCKET LIVE SYNC SERVER
// =========================================================
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
const wsClients = new Map();

function getOnlineAdminsCount() {
  const uniqueIds = new Set();
  for (const meta of wsClients.values()) {
    if (meta.isAdmin) uniqueIds.add(meta.clientId);
  }
  return uniqueIds.size;
}

function broadcastPresence() {
  const count = getOnlineAdminsCount();
  const payload = JSON.stringify({ type: 'presence:update', count });
  for (const [ws, meta] of wsClients.entries()) {
    if (meta.isAdmin && ws.readyState === 1) {
      try { ws.send(payload); } catch {}
    }
  }
}

function broadcastDelta(type, payload, { adminOnly = false, excludeClientId = null } = {}) {
  const msg = JSON.stringify({ type, ...payload, ts: Date.now() });
  for (const [ws, meta] of wsClients.entries()) {
    if (ws.readyState !== 1) continue;
    if (adminOnly && !meta.isAdmin) continue;
    if (excludeClientId && meta.clientId === excludeClientId) continue;
    try { ws.send(msg); } catch {}
  }
}

wss.on('connection', (ws) => {
  wsClients.set(ws, {
    clientId: `anon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    isAdmin: false,
    view: 'shop',
    lastPong: Date.now()
  });

  ws.on('pong', () => {
    const meta = wsClients.get(ws);
    if (meta) meta.lastPong = Date.now();
  });

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    const meta = wsClients.get(ws);
    if (!meta) return;

    if (msg.type === 'presence:join') {
      const nextClientId = String(msg.clientId || meta.clientId).slice(0, 64);
      for (const [otherWs, otherMeta] of wsClients.entries()) {
        if (otherWs !== ws && otherMeta.clientId === nextClientId) {
          wsClients.delete(otherWs);
          try { otherWs.terminate(); } catch {}
        }
      }
      meta.clientId = nextClientId;
      meta.view = String(msg.view || 'shop');

      let authed = false;
      if (msg.role === 'admin' && (msg.token || msg.password)) {
        authed = await verifyAdminCreds(msg.token, msg.password);
      }
      meta.isAdmin = authed;

      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'presence:ack', isAdmin: authed, count: authed ? getOnlineAdminsCount() : 0 }));
      }
      broadcastPresence();
    } else if (msg.type === 'presence:view') {
      meta.view = String(msg.view || meta.view);
    } else if (msg.type === 'ping') {
      meta.lastPong = Date.now();
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong' }));
    }
  });

  ws.on('close', () => {
    const meta = wsClients.get(ws);
    wsClients.delete(ws);
    if (meta?.isAdmin) broadcastPresence();
  });
});

const heartbeatInterval = setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [ws, meta] of wsClients.entries()) {
    if (now - meta.lastPong > 45000) {
      if (meta.isAdmin) changed = true;
      wsClients.delete(ws);
      try { ws.terminate(); } catch {}
      continue;
    }
    try { ws.ping(); } catch {}
  }
  if (changed) broadcastPresence();
}, 15000);
heartbeatInterval.unref();

// =========================================================
// API ENDPOINTS
// =========================================================
app.get('/api/health', (req, res) => {
  const { APP_ENV } = getConfig();
  res.json({
    status: 'ok',
    env: APP_ENV,
    cacheEntries: stateCache.size(),
    pendingWrites: gasWriteQueue.pendingCount,
    onlineAdmins: getOnlineAdminsCount()
  });
});

app.get('/api/env', (req, res) => {
  const { APP_ENV, PRIMARY_URL, SECONDARY_URL } = getConfig();
  const v = getBuildVersionInfo();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ env: APP_ENV, version: v.version, primaryUrl: PRIMARY_URL, secondaryUrl: SECONDARY_URL });
});

app.post('/api/presence/leave', (req, res) => {
  const clientId = req.body?.clientId;
  if (clientId) {
    let changed = false;
    for (const [ws, meta] of wsClients.entries()) {
      if (meta.clientId === clientId) {
        if (meta.isAdmin) changed = true;
        wsClients.delete(ws);
        try { ws.terminate(); } catch {}
      }
    }
    if (changed) broadcastPresence();
  }
  res.json({ ok: true });
});

app.post('/api/admin/login', async (req, res) => {
  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      isAuthError: true,
      message: `Too many login attempts. Please wait ${rate.retryAfterSec}s and try again.`
    });
  }

  try {
    const cleanPassword = String(req.body?.password || '').trim();
    if (!cleanPassword) return res.status(400).json({ success: false, message: 'Password is required' });

    const json = await callGasJson({ action: 'ADMIN_LOGIN', password: cleanPassword }, 2, 20000);
    if (!json.success) {
      return res.status(401).json({ success: false, isAuthError: true, message: json.message || 'Invalid Admin Password' });
    }

    resetLoginRateLimit(clientIp);
    if (json.token) verifiedTokenCache.set(`tok:${json.token}`, true, 60000);

    res.json({
      success: true,
      token: json.token || null,
      expiresAt: json.expiresAt || null,
      emailQuota: json.emailQuota ?? null,
      emailAuthorized: json.emailAuthorized !== false,
      emailError: json.emailError || null,
      senderEmail: json.senderEmail || ''
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Backend connection error: ' + error.message });
  }
});

app.post('/api/gas', async (req, res) => {
  const { APP_ENV } = getConfig();
  const payload = { ...(req.body || {}) };
  const action = payload.action;
  const senderClientId = req.headers['x-client-id'] || null;
  const forceRefresh = Boolean(payload.forceRefresh);

  if (!action) return res.status(400).json({ success: false, message: 'Missing action' });

  try {
    // 1. CACHED READS
    if (action === 'INIT') {
      const cacheKey = `INIT:${APP_ENV}`;
      if (!forceRefresh) {
        const cached = stateCache.get(cacheKey);
        if (cached) return res.json(cached);
      }
      if (!inFlightReads.has(cacheKey)) {
        const p = callGasJson(payload).then((data) => {
          if (data && data.success) stateCache.set(cacheKey, data, 45000);
          return data;
        }).finally(() => inFlightReads.delete(cacheKey));
        inFlightReads.set(cacheKey, p);
      }
      return res.json(await inFlightReads.get(cacheKey));
    }

    if (action === 'GET_PRODUCTS') {
      const cacheKey = `GET_PRODUCTS:${APP_ENV}`;
      if (!forceRefresh) {
        const cached = stateCache.get(cacheKey);
        if (cached) return res.json(cached);
      }
      if (!inFlightReads.has(cacheKey)) {
        const p = callGasJson(payload).then((data) => {
          if (data && data.success) stateCache.set(cacheKey, data, 45000);
          return data;
        }).finally(() => inFlightReads.delete(cacheKey));
        inFlightReads.set(cacheKey, p);
      }
      return res.json(await inFlightReads.get(cacheKey));
    }

    if (action === 'ADMIN_GET_ORDERS') {
      const authed = await verifyAdminCreds(payload.token, payload.password);
      if (!authed) return res.status(401).json({ success: false, isAuthError: true, message: 'Invalid or expired Admin session' });
      const cacheKey = `ADMIN_GET_ORDERS:${APP_ENV}`;
      if (!forceRefresh) {
        const cached = stateCache.get(cacheKey);
        if (cached) return res.json(cached);
      }
      if (!inFlightReads.has(cacheKey)) {
        const p = callGasJson(payload).then((data) => {
          if (data && data.success && Array.isArray(data.data)) {
            pendingOrderMutations.forEach((m) => { try { m.apply(data.data); } catch {} });
            stateCache.set(cacheKey, data, 30000);
          }
          return data;
        }).finally(() => inFlightReads.delete(cacheKey));
        inFlightReads.set(cacheKey, p);
      }
      return res.json(await inFlightReads.get(cacheKey));
    }

    // 2. FAST-PATH 0ms OPTIMISTIC ADMIN ORDER TOGGLES
    const isOptimisticOrderToggle =
      action === 'ADMIN_UPDATE_ORDER' ||
      action === 'ADMIN_UPDATE_ORDER_REMARKS' ||
      (action === 'ADMIN_UPDATE_ORDER_PAYMENT' && !payload.sendEmail);

    if (isOptimisticOrderToggle && payload.orderId) {
      const authed = await verifyAdminCreds(payload.token, payload.password);
      if (!authed) return res.status(401).json({ success: false, isAuthError: true, message: 'Invalid or expired Admin session' });

      const mutId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const applyPatch = (orders) => {
        const target = orders.find((o) => o.orderId === payload.orderId);
        if (!target) return;
        if (action === 'ADMIN_UPDATE_ORDER') target.status = payload.status;
        if (action === 'ADMIN_UPDATE_ORDER_REMARKS') target.remarks = payload.remarks ?? '';
        if (action === 'ADMIN_UPDATE_ORDER_PAYMENT') target.paymentConfirmed = Boolean(payload.isConfirmed);
      };

      patchCachedOrder(payload.orderId, (o) => applyPatch([o]));
      pendingOrderMutations.push({ id: mutId, apply: applyPatch });

      const deltaPatch = {};
      if (action === 'ADMIN_UPDATE_ORDER') deltaPatch.status = payload.status;
      if (action === 'ADMIN_UPDATE_ORDER_REMARKS') deltaPatch.remarks = payload.remarks ?? '';
      if (action === 'ADMIN_UPDATE_ORDER_PAYMENT') deltaPatch.paymentConfirmed = Boolean(payload.isConfirmed);

      broadcastDelta('delta:orders', { kind: 'patch', orderId: payload.orderId, patch: deltaPatch }, { adminOnly: true, excludeClientId: senderClientId });

      gasWriteQueue.enqueue(() => callGasJson(payload))
        .catch((err) => {
          console.error(`[FIFO WRITE FAILED] ${action}:`, err.message);
          stateCache.delete(`ADMIN_GET_ORDERS:${APP_ENV}`);
          broadcastDelta('delta:orders', { kind: 'reload' }, { adminOnly: true });
        })
        .finally(() => {
          const idx = pendingOrderMutations.findIndex((m) => m.id === mutId);
          if (idx > -1) pendingOrderMutations.splice(idx, 1);
        });

      return res.json({
        success: true,
        queued: true,
        data: action === 'ADMIN_UPDATE_ORDER_REMARKS'
          ? { success: true, remarks: payload.remarks ?? '' }
          : { success: true, emailStatus: 'Not Sent' }
      });
    }

    // 3. OTHER READS vs FIFO WRITES
    const isReadOnly = [
      'CHECK_PENDING_ORDERS',
      'LOOKUP_MY_ORDERS',
      'ADMIN_GET_QUOTA',
      'ADMIN_TEST_EMAIL',
      'ADMIN_GET_BAKE_SHEETS_FOLDER',
      'VERIFY_ADMIN_TOKEN'
    ].includes(action);

    const data = isReadOnly
      ? await callGasJson(payload)
      : await gasWriteQueue.enqueue(() => callGasJson(payload));

    if (data && data.success) {
      if (action === 'ADMIN_SAVE_SHOP') {
        stateCache.set(`INIT:${APP_ENV}`, data, 45000);
        broadcastDelta('delta:shop', { shop: data.data?.shop || null }, { excludeClientId: senderClientId });
      } else if (action === 'ADMIN_SAVE_PRODUCT' || action === 'ADMIN_DELETE_PRODUCT' || action === 'ADMIN_REORDER_PRODUCTS') {
        stateCache.set(`GET_PRODUCTS:${APP_ENV}`, data, 45000);
        stateCache.delete(`INIT:${APP_ENV}`);
        broadcastDelta('delta:products', { products: data.data || [] }, { excludeClientId: senderClientId });
      } else if (
        action === 'SUBMIT_ORDER' ||
        action === 'UPDATE_ORDER_PROOF' ||
        action === 'CUSTOMER_EDIT_ORDER' ||
        action === 'ADMIN_DELETE_ORDER' ||
        action === 'ADMIN_EDIT_ORDER' ||
        action === 'ADMIN_UPDATE_RECEIPT' ||
        action === 'ADMIN_ADD_ORDER_DOCUMENT' ||
        action === 'ADMIN_DELETE_ORDER_DOCUMENT' ||
        action === 'ADMIN_UPDATE_ORDER_PAYMENT'
      ) {
        stateCache.delete(`ADMIN_GET_ORDERS:${APP_ENV}`);
        broadcastDelta('delta:orders', { kind: 'reload' }, { adminOnly: true, excludeClientId: senderClientId });
      }
    }

    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || String(error) });
  }
});

// Strict blocklist for sensitive files
const BLOCKED_PREFIXES = ['/backend/', '/.git', '/node_modules/', '/.github/'];
const BLOCKED_EXACT = new Set(['/server.js', '/package.json', '/package-lock.json', '/tailwind.config.js', '/AGENTS.md', '/metadata.json']);

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  if (BLOCKED_EXACT.has(req.path) || BLOCKED_PREFIXES.some((p) => req.path.startsWith(p))) {
    return res.status(404).send('Not Found');
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`homebody bakery server listening on port ${PORT}`);
});

async function gracefulShutdown(signal) {
  console.log(`Received ${signal}. Draining ${gasWriteQueue.pendingCount} pending GAS write(s)...`);
  clearInterval(heartbeatInterval);
  try {
    await Promise.race([gasWriteQueue.drain(), new Promise((r) => setTimeout(r, 8000))]);
  } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
