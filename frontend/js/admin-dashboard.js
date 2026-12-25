import {
  State,
  saveState,
  escapeHTML,
  compressImage,
  SOCIAL_PLATFORMS,
  renderSocialLinksBarHtml
} from './state.js';
import { apiCall, loadShopData, adminLoginRequest } from './api.js';
import { loadQuill } from './lib-loader.js';
import { customAlert, customPrompt, showLoading, showToast } from './ui.js';
import { LiveSync } from './live-sync.js';
import { renderProductsPanelHtml, initProductsSortable } from './admin-products.js';
import { renderOrdersPanelHtml, renderBakingSummaryHtml, filterAdminOrders } from './admin-orders.js';

export function renderAdminLogin(container) {
  if (State.adminToken) {
    window.Router.navigate('admin_dashboard');
    return;
  }
  container.innerHTML = `
    <div class="p-6 flex justify-center mt-10 fade-in">
      <form onsubmit="handleAdminLogin(event)" class="bg-white dark:bg-stone-900 p-6 rounded-2xl shadow-lg w-full max-w-sm border border-stone-200 dark:border-stone-800">
        <div class="text-center mb-5">
          <span class="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 inline-flex items-center justify-center text-amber-800 dark:text-amber-300 mb-2">
            <i class="fas fa-lock"></i>
          </span>
          <h2 class="text-xl font-display font-bold">Bakery Admin Access</h2>
          <p class="text-xs text-stone-500 dark:text-stone-400 mt-1">Manage menu, orders, settings &amp; social links</p>
        </div>
        <div class="relative mb-4">
          <input type="password" id="adminPwd" placeholder="Admin Password" autocomplete="current-password" required class="w-full p-3 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
          <i class="fas fa-eye password-toggle" onclick="togglePassword(this, 'adminPwd')"></i>
        </div>
        <button type="submit" id="adminLoginBtn" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-2.5 rounded-xl font-bold transition-colors">
          Sign In
        </button>
      </form>
    </div>
  `;
  setTimeout(() => document.getElementById('adminPwd')?.focus(), 80);
}

export function togglePassword(icon, id) {
  const input = document.getElementById(id);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    icon.classList.replace('fa-eye', 'fa-eye-slash');
  } else {
    input.type = 'password';
    icon.classList.replace('fa-eye-slash', 'fa-eye');
  }
}

export async function handleAdminLogin(e) {
  e.preventDefault();
  const pwd = document.getElementById('adminPwd')?.value.trim() || '';
  if (!pwd) return customAlert('Please enter the admin password.');

  const btn = document.getElementById('adminLoginBtn');
  if (btn) { btn.disabled = true; btn.classList.add('opacity-60'); }
  showLoading(true, 'Signing in...');

  try {
    const json = await adminLoginRequest(pwd);
    const sessionToken = json.token || pwd;
    localStorage.setItem('ahb_adminSessionToken', sessionToken);
    State.adminToken = sessionToken;
    if (json.emailQuota !== null && json.emailQuota !== undefined) State.emailQuota = json.emailQuota;
    State.emailAuthorized = json.emailAuthorized !== false;
    State.emailError = json.emailError || null;
    State.senderEmail = json.senderEmail || '';
    LiveSync.refreshAuth();
    await window.Router.navigate('admin_dashboard');
  } catch (err) {
    customAlert(err.message || 'Login failed. Please try again.');
  } finally {
    showLoading(false);
    if (btn) { btn.disabled = false; btn.classList.remove('opacity-60'); }
  }
}

function renderCustomSocialRowHtml(label = '', url = '') {
  return `
    <div class="custom-social-row grid grid-cols-1 sm:grid-cols-[1fr_2fr_auto] gap-2 items-center p-2.5 sm:p-0 rounded-xl sm:rounded-none bg-white/60 sm:bg-transparent dark:bg-stone-900/60 sm:dark:bg-transparent border border-stone-200 sm:border-0 dark:border-stone-800">
      <input type="text" class="cs-label p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-950 text-xs" placeholder="Label (e.g. Telegram, Carousell)" value="${escapeHTML(label)}">
      <input type="text" class="cs-url p-2 border border-stone-300 dark:border-stone-700 rounded-lg bg-white dark:bg-stone-950 text-xs" placeholder="https://..." value="${escapeHTML(url)}">
      <button type="button" onclick="this.closest('.custom-social-row').remove(); updateSocialPreview();" class="w-full sm:w-auto px-2.5 py-2 rounded-lg text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 sm:border-0 dark:border-red-900/60 transition-colors flex items-center justify-center gap-1.5" title="Remove link"><i class="fas fa-trash-alt"></i><span class="sm:hidden">Remove link</span></button>
    </div>
  `;
}

export function addCustomSocialRow() {
  const list = document.getElementById('customSocialList');
  if (!list) return;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderCustomSocialRowHtml();
  const row = wrapper.firstElementChild;
  row.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', updateSocialPreview));
  list.appendChild(row);
}

function collectSocialLinksFromForm() {
  const links = { custom: [] };
  for (const p of SOCIAL_PLATFORMS) {
    links[p.key] = document.getElementById(`social_${p.key}`)?.value.trim() || '';
  }
  document.querySelectorAll('#customSocialList .custom-social-row').forEach((row) => {
    const label = row.querySelector('.cs-label')?.value.trim() || '';
    const url = row.querySelector('.cs-url')?.value.trim() || '';
    if (label && url) links.custom.push({ label, url });
  });
  return links;
}

export function updateSocialPreview() {
  const box = document.getElementById('socialLinksPreview');
  if (!box) return;
  const previewShop = {
    supportWhatsApp: document.getElementById('stSupportWhatsApp')?.value.trim() || '',
    socialLinks: collectSocialLinksFromForm()
  };
  const html = renderSocialLinksBarHtml(previewShop, { compact: true });
  box.innerHTML = html || '<p class="text-xs text-stone-400 italic">No social links configured yet. Add any URL above to preview storefront redirect buttons.</p>';
}

export async function renderAdminDashboard(container, { forceRefresh = false, initialTab = null } = {}) {
  if (!State.adminToken) return window.Router.navigate('admin_login');

  const tabToOpen = initialTab || State.activeAdminTab || 'settings';
  const [{ shop, products }, orders] = await Promise.all([
    loadShopData(forceRefresh),
    apiCall('ADMIN_GET_ORDERS', forceRefresh ? { forceRefresh: true } : {})
  ]);

  State.ordersCache = Array.isArray(orders) ? orders : [];
  const socialLinks = shop?.socialLinks || {};

  // Fetch email quota asynchronously
  apiCall('ADMIN_GET_QUOTA', { _silent: true }, true).then((q) => {
    if (!q) return;
    State.emailAuthorized = q.authorized !== false;
    State.emailError = q.error || null;
    State.senderEmail = q.senderEmail || '';
    if (q.remainingDailyQuota !== null && q.remainingDailyQuota !== undefined) State.emailQuota = q.remainingDailyQuota;
    const badge = document.getElementById('emailQuotaBadge');
    if (badge && State.emailAuthorized) {
      badge.innerHTML = `<i class="fas fa-envelope-open-text"></i> Email Quota: ${State.emailQuota ?? '--'}/day`;
      badge.classList.remove('hidden');
    }
    const warn = document.getElementById('emailAuthWarning');
    if (warn) warn.classList.toggle('hidden', State.emailAuthorized);
  }).catch(() => {});

  const isOpen = Boolean(shop?.isOpen);

  container.innerHTML = `
    <div class="p-0 sm:p-4 fade-in pb-16">
      <!-- Top Admin Bar -->
      <div class="flex flex-wrap justify-between items-center gap-3 mb-4 px-3 sm:px-0 pt-3 sm:pt-0">
        <div>
          <h2 class="text-2xl font-display font-bold">${escapeHTML(shop?.shopName || 'homebody bakery')} Admin</h2>
          <p class="text-xs text-stone-500 dark:text-stone-400">Single-Shop Bakery Management &middot; Environment: <strong class="uppercase">${escapeHTML(State.env)}</strong></p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" id="quickShopOpenBtn" onclick="toggleShopOpenStatus(${!isOpen})" class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border transition-colors ${isOpen ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700' : 'bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-700'}">
            <span class="w-2 h-2 rounded-full ${isOpen ? 'bg-emerald-500' : 'bg-red-500'}"></span>
            ${isOpen ? 'Shop Open (Click to Close)' : 'Shop Closed (Click to Open)'}
          </button>
          <span id="emailQuotaBadge" class="${State.emailQuota === null ? 'hidden' : ''} inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <i class="fas fa-envelope-open-text"></i> Email Quota: ${State.emailQuota ?? '--'}/day
          </span>
          <button type="button" onclick="adminSendTestEmailPrompt()" class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-white hover:bg-stone-100 dark:bg-stone-900 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 border border-stone-300 dark:border-stone-700 transition-colors">
            <i class="fas fa-paper-plane text-amber-700 dark:text-amber-400"></i> Test Email
          </button>
          <button type="button" onclick="Router.navigate('shop')" class="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-stone-900 hover:bg-black text-white dark:bg-white dark:text-stone-950 transition-colors">
            <i class="fas fa-store"></i> View Storefront
          </button>
        </div>
      </div>

      <div id="emailAuthWarning" class="${State.emailAuthorized === false ? '' : 'hidden'} mb-4 mx-3 sm:mx-0 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-800 dark:text-red-200">
        <p class="font-bold mb-1"><i class="fas fa-exclamation-triangle mr-1"></i> Email Authorization Required</p>
        <p>Open the Apps Script editor under <code>homebdy.bakes@gmail.com</code> and run <code>authorizeAndInitialize()</code> once to grant <code>MailApp</code> permission.</p>
      </div>

      <!-- Main 4-Tab Panel -->
      <div class="bg-white dark:bg-stone-900 p-3 sm:p-5 sm:rounded-2xl shadow-xs border-y sm:border border-stone-200 dark:border-stone-800">
        <div class="flex overflow-x-auto border-b border-stone-200 dark:border-stone-800 mb-5 text-sm font-semibold hide-scrollbar">
          <button type="button" onclick="switchAdminTab('settings')" id="tab-settings" class="shrink-0 px-4 py-2.5 transition-colors">Shop &amp; Social Settings</button>
          <button type="button" onclick="switchAdminTab('products')" id="tab-products" class="shrink-0 px-4 py-2.5 transition-colors">Menu &amp; Bakes (${products.length})</button>
          <button type="button" onclick="switchAdminTab('orders')" id="tab-orders" class="shrink-0 px-4 py-2.5 transition-colors">Orders (${State.ordersCache.length})</button>
          <button type="button" onclick="switchAdminTab('summary')" id="tab-summary" class="shrink-0 px-4 py-2.5 transition-colors">Baking Summary</button>
        </div>

        <!-- TAB 1: SHOP & SOCIAL SETTINGS -->
        <div id="panel-settings" class="space-y-6">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label for="stName" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Bakery Name</label>
              <input type="text" id="stName" value="${escapeHTML(shop?.shopName || 'homebody bakery')}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div>
              <label for="stTagline" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Tagline</label>
              <input type="text" id="stTagline" value="${escapeHTML(shop?.tagline || '')}" placeholder="Small-batch handcrafted bakes..." class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div>
              <label for="stShopType" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Order Mode</label>
              <select id="stShopType" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
                <option value="online" ${shop?.shopType !== 'retail' ? 'selected' : ''}>Pre-Order Bakery (Online Checkout)</option>
                <option value="retail" ${shop?.shopType === 'retail' ? 'selected' : ''}>Walk-in / Pop-Up Booth (Quick POS)</option>
              </select>
            </div>
            <div>
              <label for="stClose" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Order Cutoff Date (Optional)</label>
              <input type="date" id="stClose" value="${escapeHTML(shop?.closingDate ? String(shop.closingDate).split('T')[0] : '')}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div>
              <label for="stPaynow" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">PayNow Number / UEN</label>
              <input type="text" id="stPaynow" value="${escapeHTML(shop?.paynowNumber || '')}" placeholder="e.g. 91234567 or UEN" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div>
              <label for="stSupportWhatsApp" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Support WhatsApp Number</label>
              <input type="text" id="stSupportWhatsApp" oninput="updateSocialPreview()" value="${escapeHTML(shop?.supportWhatsApp || '')}" placeholder="e.g. 91234567" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div class="md:col-span-2">
              <label for="stCollectionInfo" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Collection Location / Delivery Info</label>
              <input type="text" id="stCollectionInfo" value="${escapeHTML(shop?.collectionInfo || '')}" placeholder="e.g. Self-collection at Tampines or islandwide delivery ($10)" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl dark:bg-stone-950 text-sm">
            </div>
            <div class="flex items-center gap-3">
              <label class="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input type="checkbox" id="stAllowDelivery" class="w-4 h-4 accent-amber-700 rounded" ${shop?.allowDelivery !== false ? 'checked' : ''}>
                Offer Delivery Option at Checkout
              </label>
            </div>
            <div>
              <label for="stBanner" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Hero Banner Image (Optional)</label>
              <div class="relative">
                <label id="stBannerLabel" for="stBanner" class="block w-full text-center p-2.5 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl cursor-pointer text-xs bg-stone-50 dark:bg-stone-950 hover:bg-stone-100 dark:hover:bg-stone-900 transition-colors truncate">Choose Hero Banner Image</label>
                <input type="file" id="stBanner" accept="image/*" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onchange="document.getElementById('stBannerLabel').textContent = this.files[0] ? this.files[0].name : 'Choose Hero Banner Image'">
              </div>
            </div>
          </div>

          <!-- SOCIAL MEDIA REDIRECT LINKS SECTION -->
          <div class="p-4 sm:p-5 rounded-2xl bg-amber-50/50 dark:bg-stone-950/60 border border-amber-200 dark:border-amber-900/60 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="font-display font-bold text-base text-stone-900 dark:text-white flex items-center gap-2">
                  <i class="fas fa-share-nodes text-amber-700 dark:text-amber-400"></i> Social Media Redirect Links
                </h3>
                <p class="text-xs text-stone-600 dark:text-stone-400 mt-0.5">Add your promotional social media addresses. Customers can click these buttons directly on your storefront to visit your accounts.</p>
              </div>
              <button type="button" onclick="addCustomSocialRow()" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-xs font-bold hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors">
                <i class="fas fa-plus text-amber-700"></i> Add Custom Link
              </button>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              ${SOCIAL_PLATFORMS.map((p) => `
                <div>
                  <label for="social_${p.key}" class="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                    <i class="${p.icon} mr-1 text-amber-700 dark:text-amber-400"></i>${p.label} URL
                  </label>
                  <input type="url" id="social_${p.key}" oninput="updateSocialPreview()" value="${escapeHTML(socialLinks[p.key] || '')}" placeholder="https://${p.key}.com/homebdy.bakes" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-white dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
                </div>
              `).join('')}
            </div>

            <div class="space-y-2">
              <p class="text-xs font-bold text-stone-600 dark:text-stone-400 uppercase tracking-wider">Custom Social / Promo Links</p>
              <div id="customSocialList" class="space-y-2">
                ${(socialLinks.custom || []).map((c) => renderCustomSocialRowHtml(c.label, c.url)).join('')}
              </div>
            </div>

            <div class="pt-3 border-t border-amber-200/70 dark:border-stone-800">
              <p class="text-[11px] font-bold uppercase tracking-wider text-stone-500 mb-2">Live Storefront Preview</p>
              <div id="socialLinksPreview"></div>
            </div>
          </div>

          <!-- Shop Announcement & Email Templates -->
          <div class="space-y-4">
            <div>
              <label class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Shop Announcement / About (Rich Text)</label>
              <div class="border border-stone-300 dark:border-stone-700 rounded-xl overflow-hidden">
                <div id="stInfo" class="min-h-[110px] text-sm dark:bg-stone-950 bg-white">${shop?.infoHtml || ''}</div>
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label for="stEmailProcessing" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Order Received Email Message</label>
                <textarea id="stEmailProcessing" rows="3" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm dark:bg-stone-950">${escapeHTML(shop?.emailProcessing || '')}</textarea>
              </div>
              <div>
                <label for="stEmailConfirmed" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Payment Confirmed Email Message</label>
                <textarea id="stEmailConfirmed" rows="3" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm dark:bg-stone-950">${escapeHTML(shop?.emailConfirmed || '')}</textarea>
              </div>
            </div>
            <div>
              <label for="stEmailFooter" class="block text-xs font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider mb-1">Email Footer Signature</label>
              <textarea id="stEmailFooter" rows="2" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm dark:bg-stone-950">${escapeHTML(shop?.emailFooter || '')}</textarea>
            </div>
          </div>

          <button type="button" id="saveShopSettingsBtn" onclick="saveShopSettings()" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-3 rounded-xl font-bold shadow-md transition-colors">
            Save Bakery &amp; Social Settings
          </button>
        </div>

        <!-- TAB 2: MENU & BAKES -->
        <div id="panel-products" class="hidden">
          ${renderProductsPanelHtml(shop, products)}
        </div>

        <!-- TAB 3: ORDERS -->
        <div id="panel-orders" class="hidden">
          ${renderOrdersPanelHtml(State.ordersCache)}
        </div>

        <!-- TAB 4: BAKING SUMMARY -->
        <div id="panel-summary" class="hidden">
          ${renderBakingSummaryHtml(State.ordersCache, products)}
        </div>
      </div>
    </div>
  `;

  updateSocialPreview();
  switchAdminTab(tabToOpen);
  filterAdminOrders();

  loadQuill().then((Quill) => {
    const el = document.getElementById('stInfo');
    if (el && Quill && !el.classList.contains('ql-container')) {
      window.quillEditor = new Quill('#stInfo', {
        theme: 'snow',
        modules: {
          toolbar: [['bold', 'italic', 'underline'], [{ list: 'ordered' }, { list: 'bullet' }], ['clean']]
        }
      });
    }
  }).catch(() => {});

  initProductsSortable();
}

export function switchAdminTab(tab) {
  State.activeAdminTab = tab;
  ['settings', 'products', 'orders', 'summary'].forEach((t) => {
    const tabBtn = document.getElementById(`tab-${t}`);
    const panel = document.getElementById(`panel-${t}`);
    if (tabBtn) {
      tabBtn.className = `shrink-0 px-4 py-2.5 transition-colors ${t === tab ? 'text-amber-800 dark:text-amber-400 border-b-2 border-amber-700 dark:border-amber-400 font-bold' : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'}`;
    }
    if (panel) panel.classList.toggle('hidden', t !== tab);
  });
}

export async function toggleShopOpenStatus(isOpen) {
  const res = await apiCall('ADMIN_SAVE_SHOP', { payload: { isOpen } });
  if (res?.shop) State.shop = res.shop;
  saveState();
  showToast(isOpen ? 'Bakery is now OPEN for orders' : 'Bakery is now CLOSED', isOpen ? 'success' : 'info');
  await renderAdminDashboard(document.getElementById('app-container'), { forceRefresh: false, initialTab: State.activeAdminTab });
}

export async function saveShopSettings() {
  const bannerInput = document.getElementById('stBanner');
  let imageBase64 = null;
  let mimeType = null;
  if (bannerInput && bannerInput.files.length > 0) {
    try {
      const compressed = await compressImage(bannerInput.files[0], 1400);
      imageBase64 = compressed.base64;
      mimeType = compressed.mimeType;
    } catch (err) {
      return customAlert(err.message);
    }
  }

  let infoHtml = '';
  if (window.quillEditor) infoHtml = window.quillEditor.root.innerHTML;
  else infoHtml = document.getElementById('stInfo')?.innerHTML || '';

  const payload = {
    shopName: document.getElementById('stName').value.trim() || 'homebody bakery',
    tagline: document.getElementById('stTagline').value.trim(),
    shopType: document.getElementById('stShopType').value,
    closingDate: document.getElementById('stClose').value,
    paynowNumber: document.getElementById('stPaynow').value.trim(),
    supportWhatsApp: document.getElementById('stSupportWhatsApp').value.trim(),
    collectionInfo: document.getElementById('stCollectionInfo').value.trim(),
    allowDelivery: Boolean(document.getElementById('stAllowDelivery')?.checked),
    socialLinks: collectSocialLinksFromForm(),
    infoHtml,
    emailProcessing: document.getElementById('stEmailProcessing').value,
    emailConfirmed: document.getElementById('stEmailConfirmed').value,
    emailFooter: document.getElementById('stEmailFooter').value
  };
  if (imageBase64) {
    payload.imageBase64 = imageBase64;
    payload.mimeType = mimeType;
  }

  const res = await apiCall('ADMIN_SAVE_SHOP', { payload });
  if (res?.shop) State.shop = res.shop;
  saveState();
  showToast('Bakery & social media settings saved!', 'success');
  await renderAdminDashboard(document.getElementById('app-container'), { forceRefresh: false, initialTab: 'settings' });
}

export async function adminSendTestEmailPrompt() {
  const toEmail = await customPrompt({
    title: 'Send Test Email',
    message: 'Send a sample bakery confirmation email via Google Apps Script to test delivery.',
    placeholder: 'you@example.com',
    defaultValue: State.senderEmail || 'homebdy.bakes@gmail.com',
    inputType: 'email',
    confirmText: 'Send Test Email'
  });
  if (!toEmail) return;
  try {
    const res = await apiCall('ADMIN_TEST_EMAIL', { toEmail });
    if (res?.emailStatus === 'Sent') {
      if (res.remainingDailyQuota !== null && res.remainingDailyQuota !== undefined) State.emailQuota = res.remainingDailyQuota;
      customAlert(`Test email sent to ${res.recipient}! Remaining daily quota: ${res.remainingDailyQuota ?? '--'}/day.`);
    } else {
      customAlert(`Test email failed:\n${res?.emailStatus || 'Unknown error'}`);
    }
  } catch {}
}
