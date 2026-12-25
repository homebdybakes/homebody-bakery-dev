// Shared reactive application state & safe utilities for homebody bakery

export const State = {
  env: (typeof window !== 'undefined' && window.BAKERY_CONFIG?.APP_ENV) || 'Prod',
  shop: (() => {
    try { return JSON.parse(sessionStorage.getItem('ahb_shop')) || null; } catch { return null; }
  })(),
  products: (() => {
    try { return JSON.parse(sessionStorage.getItem('ahb_products')) || []; } catch { return []; }
  })(),
  cart: (() => {
    try { return JSON.parse(localStorage.getItem('ahb_cart')) || []; } catch { return []; }
  })(),
  adminToken: localStorage.getItem('ahb_adminSessionToken') || null,
  emailQuota: null,
  emailAuthorized: true,
  emailError: null,
  senderEmail: '',
  ordersCache: [],
  currentView: 'shop',
  activeAdminTab: 'settings',
  selectedCategory: 'All',
  shopSearchQuery: ''
};

export function saveState() {
  if (State.shop) {
    try { sessionStorage.setItem('ahb_shop', JSON.stringify(State.shop)); } catch {}
  }
  if (Array.isArray(State.products)) {
    try { sessionStorage.setItem('ahb_products', JSON.stringify(State.products)); } catch {}
  }
  try { localStorage.setItem('ahb_cart', JSON.stringify(State.cart)); } catch {}
}

export function getPendingOrders() {
  try {
    const parsed = JSON.parse(localStorage.getItem('ahb_pendingOrders') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePendingOrders(list) {
  try { localStorage.setItem('ahb_pendingOrders', JSON.stringify(Array.isArray(list) ? list : [])); } catch {}
}

export function toggleDarkMode() {
  const html = document.documentElement;
  html.classList.toggle('dark');
  localStorage.theme = html.classList.contains('dark') ? 'dark' : 'light';
}

export function initTheme() {
  if (localStorage.theme === 'dark') {
    document.documentElement.classList.add('dark');
  }
}

export function escapeHTML(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>'"]/g, (tag) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[tag] || tag));
}

export function sanitizeHtml(html) {
  const raw = String(html || '');
  if (typeof window !== 'undefined' && window.DOMPurify) {
    return window.DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  }
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

export function sanitizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(javascript|data|vbscript):/i.test(s)) return '';
  if (!/^https?:\/\//i.test(s)) return 'https://' + s.replace(/^\/+/, '');
  return s;
}

export function isShopOpen(shop) {
  if (!shop || !shop.isOpen) return false;
  if (shop.closingDate) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const closeStr = String(shop.closingDate).substring(0, 10);
    if (todayStr > closeStr) return false;
  }
  return true;
}

export function getCartTotal() {
  return State.cart.reduce((sum, item) => sum + (Number(item.price) * Number(item.qty)), 0).toFixed(2);
}

export function updateCartCount() {
  const count = State.cart.reduce((sum, item) => sum + Number(item.qty), 0);
  const badge = document.getElementById('headerCartCount');
  if (!badge) return;
  badge.innerText = String(count);
  badge.classList.toggle('hidden', count === 0);
}

export function compressImage(file, maxSize = 800, preservePng = false) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No file selected.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;
          if (w > maxSize || h > maxSize) {
            if (w > h) {
              h = Math.round((h / w) * maxSize);
              w = maxSize;
            } else {
              w = Math.round((w / h) * maxSize);
              h = maxSize;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          const usePng = preservePng && file.type === 'image/png';
          if (!usePng) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve({
            base64: canvas.toDataURL(usePng ? 'image/png' : 'image/jpeg', 0.82),
            mimeType: usePng ? 'image/png' : 'image/jpeg'
          });
        } catch (err) {
          reject(err);
        }
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export function driveImageUrl(fileId) {
  return `https://lh3.googleusercontent.com/d/${fileId}`;
}

export function drivePdfViewUrl(fileId) {
  return `https://drive.google.com/file/d/${fileId}/view`;
}

export const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', icon: 'fab fa-instagram', pillClass: 'bg-pink-50 hover:bg-pink-100 text-pink-700 border-pink-200 dark:bg-pink-950/50 dark:hover:bg-pink-950/80 dark:text-pink-300 dark:border-pink-800' },
  { key: 'tiktok', label: 'TikTok', icon: 'fab fa-tiktok', pillClass: 'bg-stone-100 hover:bg-stone-200 text-stone-900 border-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-100 dark:border-stone-700' },
  { key: 'facebook', label: 'Facebook', icon: 'fab fa-facebook', pillClass: 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:hover:bg-blue-950/80 dark:text-blue-300 dark:border-blue-800' },
  { key: 'threads', label: 'Threads', icon: 'fab fa-threads', pillClass: 'bg-stone-100 hover:bg-stone-200 text-stone-800 border-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-200 dark:border-stone-700' },
  { key: 'xiaohongshu', label: 'Xiaohongshu', icon: 'fas fa-book-open', pillClass: 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:hover:bg-rose-950/80 dark:text-rose-300 dark:border-rose-800' },
  { key: 'youtube', label: 'YouTube', icon: 'fab fa-youtube', pillClass: 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200 dark:bg-red-950/50 dark:hover:bg-red-950/80 dark:text-red-300 dark:border-red-800' },
  { key: 'website', label: 'Website', icon: 'fas fa-globe', pillClass: 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-950/80 dark:text-amber-300 dark:border-amber-800' }
];

export function collectActiveSocialItems(shop) {
  const links = shop?.socialLinks || {};
  const items = [];
  for (const p of SOCIAL_PLATFORMS) {
    const url = sanitizeUrl(links[p.key]);
    if (url) {
      items.push({ label: p.label, url, icon: p.icon, pillClass: p.pillClass });
    }
  }
  if (shop?.supportWhatsApp) {
    const digits = String(shop.supportWhatsApp).replace(/\D/g, '');
    if (digits.length >= 7) {
      const waDigits = digits.length === 8 ? `65${digits}` : digits;
      items.push({
        label: 'WhatsApp',
        url: `https://wa.me/${waDigits}`,
        icon: 'fab fa-whatsapp',
        pillClass: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-800'
      });
    }
  }
  if (Array.isArray(links.custom)) {
    for (const c of links.custom) {
      const url = sanitizeUrl(c?.url);
      const label = String(c?.label || '').trim();
      if (label && url) {
        items.push({
          label,
          url,
          icon: 'fas fa-arrow-up-right-from-square',
          pillClass: 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-950/80 dark:text-amber-200 dark:border-amber-800'
        });
      }
    }
  }
  return items;
}

export function renderSocialLinksBarHtml(shop, { compact = false, centered = false } = {}) {
  const items = collectActiveSocialItems(shop);
  if (items.length === 0) return '';
  return `
    <div class="flex flex-wrap items-center ${centered ? 'justify-center' : ''} gap-2 ${compact ? '' : 'mt-3'}" data-social-links-bar>
      ${items.map((item) => `
        <a href="${escapeHTML(item.url)}" target="_blank" rel="noopener noreferrer" data-social-link="${escapeHTML(item.label)}" class="inline-flex items-center gap-1.5 ${compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs sm:text-sm'} rounded-full font-semibold border transition-all hover:scale-[1.02] active:scale-95 shadow-xs ${item.pillClass}">
          <i class="${escapeHTML(item.icon)}"></i>
          <span>${escapeHTML(item.label)}</span>
        </a>
      `).join('')}
    </div>
  `;
}
