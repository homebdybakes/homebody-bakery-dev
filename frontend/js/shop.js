import {
  State,
  saveState,
  escapeHTML,
  sanitizeHtml,
  isShopOpen,
  getCartTotal,
  updateCartCount,
  compressImage,
  getPendingOrders,
  savePendingOrders,
  driveImageUrl,
  drivePdfViewUrl,
  renderSocialLinksBarHtml
} from './state.js';
import { apiCall, loadShopData } from './api.js';
import { loadPanzoom, loadDOMPurify } from './lib-loader.js';
import { customAlert, showLoading, showToast } from './ui.js';
import { renderQR } from './paynow.js';

export function getCheckoutOrderId() {
  let currentOrderRef = sessionStorage.getItem('ahb_currentOrderRef');
  if (!currentOrderRef) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    currentOrderRef = '';
    for (let i = 0; i < 6; i++) currentOrderRef += chars.charAt(Math.floor(Math.random() * chars.length));
    sessionStorage.setItem('ahb_currentOrderRef', currentOrderRef);
  }
  return `AHB-${currentOrderRef}`;
}

function buildSupportWhatsAppUrl(supportPhone, orderId, customerName, shopName) {
  const digits = String(supportPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  const sgDigits = digits.length === 8 ? `65${digits}` : digits;
  const text = `Hi ${shopName || 'homebody bakery'}, I have an inquiry regarding my order.\nOrder ID: ${orderId}\nName: ${customerName || ''}`;
  return `https://wa.me/${sgDigits}?text=${encodeURIComponent(text)}`;
}

function getShopViewMode() {
  try {
    const saved = localStorage.getItem('ahb_shopViewMode');
    if (saved === 'tile' || saved === 'list') return saved;
  } catch {}
  return 'tile';
}

function setShopViewMode(mode) {
  const clean = mode === 'list' ? 'list' : 'tile';
  try { localStorage.setItem('ahb_shopViewMode', clean); } catch {}
  return clean;
}

function renderPendingBannerHtml(pendingOrders) {
  if (!pendingOrders || pendingOrders.length === 0) return '';
  const count = pendingOrders.length;
  const totalDue = pendingOrders.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);

  return `
    <div class="mb-5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 shadow-xs overflow-hidden" data-pending-banner>
      <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 dark:border-amber-800/60">
        <div class="flex items-center gap-2 min-w-0">
          <i class="fas fa-clock text-amber-600 dark:text-amber-400 shrink-0"></i>
          <h3 class="font-bold text-sm text-amber-900 dark:text-amber-200">${count === 1 ? 'Pending Payment' : 'Pending Payments'}</h3>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/80 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200">${count}</span>
        </div>
        ${count > 1 ? `<span class="text-xs font-bold text-amber-900 dark:text-amber-300">Total: $${totalDue.toFixed(2)}</span>` : ''}
      </div>
      <div class="divide-y divide-amber-200/70 dark:divide-amber-800/50">
        ${pendingOrders.map((p, idx) => {
          const itemSummary = Array.isArray(p.cart) && p.cart.length > 0
            ? p.cart.map((i) => `${i.qty}x ${i.name}`).join(', ')
            : 'Upload payment screenshot';
          const amt = parseFloat(p.amount);
          return `
            <button type="button" data-pending-idx="${idx}" class="pending-order-card w-full text-left px-4 py-3 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 transition-colors flex items-center justify-between gap-3">
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="text-xs font-mono font-bold text-amber-950 dark:text-amber-200">${escapeHTML(p.orderId)}</span>
                  ${Number.isFinite(amt) ? `<span class="text-xs font-bold text-amber-800 dark:text-amber-300">$${amt.toFixed(2)}</span>` : ''}
                </div>
                <p class="text-xs text-amber-800/90 dark:text-amber-400 truncate mt-0.5">${escapeHTML(itemSummary)}</p>
              </div>
              <span class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold shrink-0">
                <span>PayNow</span>
                <i class="fas fa-chevron-right text-[10px]"></i>
              </span>
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderQtyControlHtml(product, inCart, isTile = false, shopOpen = true) {
  if (!shopOpen) {
    return `<span class="inline-flex items-center justify-center ${isTile ? 'w-full ' : ''}px-3 py-1.5 rounded-lg text-xs font-bold bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 border border-stone-200 dark:border-stone-700">Ordering Closed</span>`;
  }
  if (product.isAvailable === false) {
    return `<span class="inline-flex items-center justify-center ${isTile ? 'w-full ' : ''}px-3 py-1.5 rounded-lg text-xs font-bold bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-800">Sold Out</span>`;
  }
  const safeId = escapeHTML(product.id);
  if (inCart) {
    return `
      <div class="flex items-center ${isTile ? 'justify-between w-full' : 'w-fit'} bg-amber-50 dark:bg-stone-800 rounded-lg border border-amber-200 dark:border-stone-600 h-8 shrink-0">
        <button type="button" data-pid="${safeId}" onclick="updateQty(this.dataset.pid, -1)" class="w-8 h-8 flex items-center justify-center font-bold text-base text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-stone-700 rounded-l-lg">-</button>
        <span class="w-7 text-center font-bold text-sm" id="qty-${safeId}">${inCart.qty}</span>
        <button type="button" data-pid="${safeId}" onclick="updateQty(this.dataset.pid, 1)" class="w-8 h-8 flex items-center justify-center font-bold text-base text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-stone-700 rounded-r-lg">+</button>
      </div>
    `;
  }
  return `<button type="button" data-pid="${safeId}" onclick="updateQty(this.dataset.pid, 1)" class="${isTile ? 'w-full ' : ''}bg-amber-700 hover:bg-amber-800 text-white px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shrink-0 shadow-xs">Add to Bag</button>`;
}

function getFilteredProducts() {
  const q = (State.shopSearchQuery || '').trim().toLowerCase();
  const cat = State.selectedCategory || 'All';
  return (State.products || []).filter((p) => {
    if (cat !== 'All' && (p.category || 'Signature Bakes') !== cat) return false;
    if (q) {
      const hay = `${p.name || ''} ${p.description || ''} ${p.category || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderProductsGridHtml(products, viewMode, shopOpen) {
  if (!products || products.length === 0) {
    return `
      <div class="col-span-full bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-8 text-center">
        <i class="fas fa-cookie-bite text-3xl text-amber-600/70 mb-2"></i>
        <p class="font-semibold text-stone-700 dark:text-stone-300">No bakes match your selection yet.</p>
        <p class="text-xs text-stone-500 dark:text-stone-400 mt-1">Check back soon for fresh batches from the oven!</p>
      </div>
    `;
  }

  const isTile = viewMode === 'tile';
  return products.map((p) => {
    const inCart = State.cart.find((c) => c.id === p.id);
    const soldOut = p.isAvailable === false;
    const safeId = escapeHTML(p.id);

    if (isTile) {
      return `
        <div class="bg-white dark:bg-stone-900 rounded-2xl shadow-xs border border-stone-200/90 dark:border-stone-800 overflow-hidden flex flex-col h-full transition-shadow hover:shadow-md ${soldOut ? 'opacity-65' : ''}">
          ${p.imageId
            ? `<img src="${driveImageUrl(p.imageId)}" loading="lazy" decoding="async" alt="${escapeHTML(p.name)}" class="w-full aspect-square object-cover bg-stone-100 dark:bg-stone-800">`
            : '<div class="w-full aspect-square bg-gradient-to-br from-amber-50 to-orange-100/70 dark:from-stone-800 dark:to-stone-900 flex flex-col items-center justify-center text-amber-700/50 dark:text-amber-400/40"><i class="fas fa-cake-candles text-3xl mb-1"></i><span class="text-[11px] font-semibold">Fresh Bake</span></div>'
          }
          <div class="p-3 sm:p-3.5 flex-1 flex flex-col justify-between gap-2.5">
            <div>
              ${p.category ? `<span class="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 mb-1.5">${escapeHTML(p.category)}</span>` : ''}
              <h3 class="font-display font-bold text-base leading-snug text-stone-900 dark:text-white break-words">${escapeHTML(p.name)}</h3>
              ${p.description ? `<p class="text-xs text-stone-600 dark:text-stone-400 mt-1 break-words line-clamp-3 whitespace-pre-wrap">${escapeHTML(p.description)}</p>` : ''}
              ${p.stockLimit ? `<p class="text-[11px] text-amber-700 dark:text-amber-400 font-semibold mt-1.5"><i class="fas fa-fire-flame-curved mr-1"></i>Small batch (${p.stockLimit} max)</p>` : ''}
            </div>
            <div class="space-y-2 pt-1 border-t border-stone-100 dark:border-stone-800">
              <div class="font-bold text-amber-800 dark:text-amber-400 text-lg">$${Number(p.price).toFixed(2)}</div>
              <div id="btn-container-${safeId}" class="w-full flex items-center">${renderQtyControlHtml(p, inCart, true, shopOpen)}</div>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="bg-white dark:bg-stone-900 rounded-2xl shadow-xs p-3.5 flex gap-3.5 border border-stone-200/90 dark:border-stone-800 h-full hover:shadow-md transition-shadow ${soldOut ? 'opacity-65' : ''}">
        ${p.imageId
          ? `<img src="${driveImageUrl(p.imageId)}" loading="lazy" decoding="async" alt="${escapeHTML(p.name)}" class="w-24 h-24 sm:w-28 sm:h-28 shrink-0 self-start object-cover rounded-xl bg-stone-100 dark:bg-stone-800">`
          : '<div class="w-24 h-24 sm:w-28 sm:h-28 shrink-0 self-start bg-gradient-to-br from-amber-50 to-orange-100/70 dark:from-stone-800 dark:to-stone-900 rounded-xl flex flex-col items-center justify-center text-amber-700/50 dark:text-amber-400/40"><i class="fas fa-cake-candles text-2xl"></i></div>'
        }
        <div class="flex-1 min-w-0 flex flex-col justify-between h-full">
          <div>
            ${p.category ? `<span class="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 mb-1">${escapeHTML(p.category)}</span>` : ''}
            <h3 class="font-display font-bold text-base sm:text-lg leading-tight text-stone-900 dark:text-white break-words">${escapeHTML(p.name)}</h3>
            ${p.description ? `<p class="text-xs text-stone-600 dark:text-stone-400 mt-1 break-words whitespace-pre-wrap">${escapeHTML(p.description)}</p>` : ''}
            ${p.stockLimit ? `<p class="text-[11px] text-amber-700 dark:text-amber-400 font-semibold mt-1"><i class="fas fa-fire-flame-curved mr-1"></i>Small batch (${p.stockLimit} max)</p>` : ''}
          </div>
          <div class="flex justify-between items-end mt-3 gap-2 flex-wrap">
            <span class="font-bold text-amber-800 dark:text-amber-400 text-lg">$${Number(p.price).toFixed(2)}</span>
            <div id="btn-container-${safeId}" class="shrink-0 flex items-center">${renderQtyControlHtml(p, inCart, false, shopOpen)}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

export async function renderShop(container) {
  sessionStorage.removeItem('ahb_currentOrderRef');
  const { shop, products } = await loadShopData();
  await loadDOMPurify();

  const shopName = shop?.shopName || 'homebody bakery';
  const titleEl = document.getElementById('appTitleDisplay');
  if (titleEl) titleEl.innerText = shopName;
  document.title = shopName;

  // Prune any sold-out or removed items from cart
  State.cart = State.cart.filter((c) => {
    const match = (products || []).find((p) => p.id === c.id);
    return match && match.isAvailable !== false;
  });
  saveState();
  updateCartCount();

  const openNow = isShopOpen(shop);
  const pendingOrders = getPendingOrders().sort((a, b) => (b.date || 0) - (a.date || 0));
  const socialBarHtml = renderSocialLinksBarHtml(shop);

  const categories = ['All', ...Array.from(new Set((products || []).map((p) => p.category || 'Signature Bakes').filter(Boolean)))];
  if (!categories.includes(State.selectedCategory)) State.selectedCategory = 'All';

  let viewMode = getShopViewMode();
  const gridClassesFor = (m) => m === 'tile'
    ? 'grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
    : 'grid grid-cols-1 md:grid-cols-2 gap-3.5';

  const filteredProducts = getFilteredProducts();

  container.innerHTML = `
    <div class="fade-in pb-28 pt-3 sm:pt-4">
      ${renderPendingBannerHtml(pendingOrders)}

      <!-- Bakery Hero & Info Card -->
      <section class="bg-white dark:bg-stone-900 rounded-3xl shadow-xs border border-stone-200/90 dark:border-stone-800 overflow-hidden mb-6">
        ${shop?.bannerImageId
          ? `<div class="w-full h-44 sm:h-60 md:h-72 bg-stone-100 dark:bg-stone-800 overflow-hidden"><img src="${driveImageUrl(shop.bannerImageId)}" alt="${escapeHTML(shopName)}" decoding="async" class="w-full h-full object-cover"></div>`
          : `<div class="w-full h-28 sm:h-36 bg-gradient-to-r from-amber-100 via-orange-50 to-amber-100 dark:from-stone-900 dark:via-amber-950/30 dark:to-stone-900 flex items-center justify-center border-b border-stone-200/70 dark:border-stone-800">
              <div class="text-center px-4">
                <span class="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-amber-800 dark:text-amber-300"><i class="fas fa-wheat-awn"></i> Artisanal Home Bakery</span>
              </div>
            </div>`
        }

        <div class="p-5 sm:p-6">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 mb-1.5">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${openNow ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'}">
                  <span class="w-2 h-2 rounded-full ${openNow ? 'bg-emerald-500' : 'bg-red-500'}"></span>
                  ${openNow ? 'Open for Orders' : 'Currently Closed'}
                </span>
                ${shop?.closingDate ? `<span class="text-xs font-semibold text-stone-600 dark:text-stone-400"><i class="far fa-calendar-alt mr-1"></i>Order cutoff: ${escapeHTML(String(shop.closingDate).substring(0, 10))}</span>` : ''}
              </div>
              <h2 class="text-2xl sm:text-3xl font-display font-bold text-stone-900 dark:text-white tracking-tight">${escapeHTML(shopName)}</h2>
              ${shop?.tagline ? `<p class="text-sm text-stone-600 dark:text-stone-400 mt-1">${escapeHTML(shop.tagline)}</p>` : ''}
            </div>
          </div>

          ${socialBarHtml ? `
            <div class="mt-4 pt-3.5 border-t border-stone-100 dark:border-stone-800">
              <p class="text-[11px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">Connect &amp; Follow Us</p>
              ${socialBarHtml}
            </div>
          ` : ''}

          ${shop?.infoHtml ? `
            <div class="mt-4 pt-3.5 border-t border-stone-100 dark:border-stone-800 prose dark:prose-invert prose-sm max-w-none text-stone-700 dark:text-stone-300 leading-relaxed">
              ${sanitizeHtml(shop.infoHtml)}
            </div>
          ` : ''}

          ${shop?.collectionInfo ? `
            <div class="mt-4 p-3 rounded-xl bg-bakery-cream dark:bg-stone-950/70 border border-stone-200 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 flex items-start gap-2">
              <i class="fas fa-location-dot text-amber-700 dark:text-amber-400 mt-0.5 shrink-0"></i>
              <span>${escapeHTML(shop.collectionInfo)}</span>
            </div>
          ` : ''}
        </div>
      </section>

      ${shop?.summaryImageId ? `
        <div class="relative w-full rounded-2xl shadow-xs border border-stone-200 dark:border-stone-800 mb-5 overflow-hidden bg-white dark:bg-stone-900" style="height: 55vh;">
          <img src="${driveImageUrl(shop.summaryImageId)}" id="summaryZoomImage" loading="lazy" decoding="async" alt="Menu Poster" class="w-full h-full object-contain">
          <div class="absolute bottom-3 right-3 bg-black/60 text-white text-[10px] font-bold px-2.5 py-1.5 rounded-lg pointer-events-none flex items-center gap-1.5">
            <i class="fas fa-search-plus"></i> Pinch / Scroll to zoom
          </div>
        </div>
      ` : ''}

      ${shop?.summaryPdfId ? `
        <a href="${drivePdfViewUrl(shop.summaryPdfId)}" target="_blank" rel="noopener noreferrer" class="block w-full bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 py-3 px-4 rounded-xl font-bold mb-5 text-center border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors">
          <i class="fas fa-file-pdf mr-2"></i>View ${escapeHTML(shop.summaryPdfName || 'Full Bakery Menu PDF')}
        </a>
      ` : ''}

      <!-- Bake Menu Header & Controls -->
      <section>
        <div class="flex flex-wrap items-center justify-between gap-2.5 mb-3">
          <h3 class="text-xl font-display font-bold flex items-center gap-2 text-stone-900 dark:text-white">
            <i class="fas fa-cookie-bite text-amber-700 dark:text-amber-400"></i> Fresh From The Oven
          </h3>
          <div class="flex items-center gap-2">
            <div class="relative">
              <i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400"></i>
              <input type="search" id="shopSearchInput" value="${escapeHTML(State.shopSearchQuery)}" placeholder="Search bakes..." class="pl-7 pr-3 py-1.5 w-36 sm:w-48 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs focus:outline-none focus:ring-2 focus:ring-amber-600">
            </div>
            <div class="inline-flex items-center rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 p-0.5 shadow-xs" role="group" aria-label="Menu layout">
              <button type="button" id="shopViewTileBtn" aria-pressed="${viewMode === 'tile'}" class="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors ${viewMode === 'tile' ? 'bg-amber-700 text-white' : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'}">
                <i class="fas fa-th-large text-[11px]"></i><span class="hidden sm:inline">Tile</span>
              </button>
              <button type="button" id="shopViewListBtn" aria-pressed="${viewMode === 'list'}" class="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-amber-700 text-white' : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white'}">
                <i class="fas fa-list text-[11px]"></i><span class="hidden sm:inline">List</span>
              </button>
            </div>
          </div>
        </div>

        ${categories.length > 2 ? `
          <div class="flex flex-wrap gap-1.5 mb-4" id="categoryFilterBar">
            ${categories.map((cat) => {
              const active = State.selectedCategory === cat;
              return `<button type="button" data-cat="${escapeHTML(cat)}" class="shop-cat-chip px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'bg-amber-700 text-white border-amber-700' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100 dark:bg-stone-900 dark:text-stone-300 dark:border-stone-700 dark:hover:bg-stone-800'}">${escapeHTML(cat)}</button>`;
            }).join('')}
          </div>
        ` : ''}

        <div class="${gridClassesFor(viewMode)}" id="productList" data-view-mode="${viewMode}">
          ${renderProductsGridHtml(filteredProducts, viewMode, openNow)}
        </div>
      </section>

      <!-- Storefront Footer with Social Media Redirects -->
      <footer class="mt-12 pt-6 border-t border-stone-200 dark:border-stone-800 text-center space-y-3">
        <p class="font-display font-semibold text-base text-stone-800 dark:text-stone-200">${escapeHTML(shopName)}</p>
        ${socialBarHtml ? `<div class="flex justify-center">${renderSocialLinksBarHtml(shop, { compact: true, centered: true })}</div>` : ''}
        <p class="text-xs text-stone-500 dark:text-stone-400">Handcrafted with care &middot; Powered by homebody bakery</p>
      </footer>

      ${openNow ? `
        <div class="fixed bottom-0 left-0 right-0 p-3.5 bg-white/95 backdrop-blur dark:bg-stone-900/95 border-t border-stone-200 dark:border-stone-800 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] z-30">
          <div class="max-w-6xl mx-auto">
            <button type="button" onclick="Router.navigate('cart')" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-3 rounded-xl font-bold shadow-md flex justify-between px-5 items-center transition-colors">
              <span class="flex items-center gap-2"><i class="fas fa-shopping-bag"></i> View Bag</span>
              <span id="bottomTotal" class="bg-amber-900/50 px-2.5 py-0.5 rounded-lg text-sm font-mono">$${getCartTotal()}</span>
            </button>
          </div>
        </div>
      ` : ''}
    </div>
  `;

  // Bind pending payment cards
  container.querySelectorAll('.pending-order-card').forEach((btn) => {
    btn.onclick = () => {
      const p = pendingOrders[Number(btn.dataset.pendingIdx)];
      if (p) {
        window.Router.navigate('payment', {
          orderId: p.orderId,
          email: p.email || '',
          amount: p.amount,
          name: p.name || ''
        });
      }
    };
  });

  const rerenderCatalog = () => {
    const listEl = document.getElementById('productList');
    if (listEl) {
      listEl.className = gridClassesFor(viewMode);
      listEl.dataset.viewMode = viewMode;
      listEl.innerHTML = renderProductsGridHtml(getFilteredProducts(), viewMode, openNow);
    }
  };

  const applyViewMode = (nextMode) => {
    viewMode = setShopViewMode(nextMode);
    const listBtn = document.getElementById('shopViewListBtn');
    const tileBtn = document.getElementById('shopViewTileBtn');
    const activeCls = 'inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors bg-amber-700 text-white';
    const inactiveCls = 'inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg transition-colors text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white';
    if (listBtn) {
      listBtn.className = viewMode === 'list' ? activeCls : inactiveCls;
      listBtn.setAttribute('aria-pressed', String(viewMode === 'list'));
    }
    if (tileBtn) {
      tileBtn.className = viewMode === 'tile' ? activeCls : inactiveCls;
      tileBtn.setAttribute('aria-pressed', String(viewMode === 'tile'));
    }
    rerenderCatalog();
  };

  document.getElementById('shopViewListBtn')?.addEventListener('click', () => applyViewMode('list'));
  document.getElementById('shopViewTileBtn')?.addEventListener('click', () => applyViewMode('tile'));

  document.getElementById('shopSearchInput')?.addEventListener('input', (ev) => {
    State.shopSearchQuery = ev.target.value;
    rerenderCatalog();
  });

  container.querySelectorAll('.shop-cat-chip').forEach((chip) => {
    chip.onclick = () => {
      State.selectedCategory = chip.dataset.cat || 'All';
      container.querySelectorAll('.shop-cat-chip').forEach((c) => {
        const active = c.dataset.cat === State.selectedCategory;
        c.className = `shop-cat-chip px-3 py-1 rounded-full text-xs font-bold border transition-colors ${active ? 'bg-amber-700 text-white border-amber-700' : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100 dark:bg-stone-900 dark:text-stone-300 dark:border-stone-700 dark:hover:bg-stone-800'}`;
      });
      rerenderCatalog();
    };
  });

  if (shop?.summaryImageId) {
    loadPanzoom().then((pz) => {
      const img = document.getElementById('summaryZoomImage');
      if (img && typeof pz === 'function') {
        pz(img, { maxZoom: 5, minZoom: 1, bounds: true, boundsPadding: 0.1 });
      }
    }).catch(() => {});
  }
}

export function updateQty(id, delta) {
  const product = (State.products || []).find((p) => p.id === id);
  if (product && product.isAvailable === false && delta > 0) {
    showToast('This bake is sold out.', 'warning');
    return;
  }

  let item = State.cart.find((c) => c.id === id);
  if (!item) {
    if (delta > 0 && product) {
      item = { ...product, qty: 1 };
      State.cart.push(item);
    }
  } else {
    item.qty += delta;
    if (item.qty <= 0) {
      State.cart = State.cart.filter((c) => c.id !== id);
    }
  }
  updateCartCount();
  saveState();

  const btnContainer = document.getElementById(`btn-container-${id}`);
  if (btnContainer && product) {
    const inCart = State.cart.find((c) => c.id === id);
    const isTile = document.getElementById('productList')?.dataset.viewMode === 'tile';
    btnContainer.innerHTML = renderQtyControlHtml(product, inCart, isTile, isShopOpen(State.shop));
  }

  if (State.currentView === 'cart') {
    renderCartPage(document.getElementById('app-container'));
  }

  const totalEl = document.getElementById('bottomTotal');
  if (totalEl) totalEl.innerText = `$${getCartTotal()}`;
}

export async function renderCartPage(container) {
  sessionStorage.removeItem('ahb_currentOrderRef');
  if (State.cart.length === 0) {
    container.innerHTML = `
      <div class="p-10 text-center fade-in max-w-md mx-auto">
        <div class="w-16 h-16 rounded-full bg-amber-50 dark:bg-stone-900 border border-amber-200 dark:border-stone-800 flex items-center justify-center mx-auto mb-4 text-amber-700 dark:text-amber-400">
          <i class="fas fa-shopping-bag text-2xl"></i>
        </div>
        <h2 class="text-xl font-display font-bold mb-2">Your bag is empty</h2>
        <p class="text-sm text-stone-500 dark:text-stone-400 mb-5">Add some freshly baked goodies to get started.</p>
        <button type="button" onclick="Router.navigate('shop')" class="bg-amber-700 hover:bg-amber-800 text-white px-6 py-2.5 rounded-xl font-bold text-sm transition-colors">Browse Menu</button>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="p-3 sm:p-4 fade-in pb-28 max-w-2xl mx-auto">
      <h2 class="text-2xl font-display font-bold mb-4 flex items-center gap-2"><i class="fas fa-shopping-bag text-amber-700 dark:text-amber-400"></i> Your Bag</h2>
      <div class="space-y-3">
        ${State.cart.map((c) => `
          <div class="flex justify-between items-center bg-white dark:bg-stone-900 p-4 rounded-2xl shadow-xs border border-stone-200 dark:border-stone-800 gap-3">
            <div class="flex-1 min-w-0">
              <p class="font-bold text-stone-900 dark:text-white break-words">${escapeHTML(c.name)}</p>
              <p class="text-xs sm:text-sm text-stone-600 dark:text-stone-400 mt-0.5">$${Number(c.price).toFixed(2)} &times; ${c.qty} = <span class="font-bold text-amber-800 dark:text-amber-400">$${(Number(c.price) * c.qty).toFixed(2)}</span></p>
            </div>
            <div class="flex items-center bg-amber-50 dark:bg-stone-800 rounded-lg border border-amber-200 dark:border-stone-700 shrink-0">
              <button type="button" data-pid="${escapeHTML(c.id)}" onclick="updateQty(this.dataset.pid, -1)" class="w-8 h-8 font-bold text-amber-800 dark:text-amber-300">-</button>
              <span class="w-7 text-center text-sm font-bold">${c.qty}</span>
              <button type="button" data-pid="${escapeHTML(c.id)}" onclick="updateQty(this.dataset.pid, 1)" class="w-8 h-8 font-bold text-amber-800 dark:text-amber-300">+</button>
            </div>
          </div>
        `).join('')}
      </div>

      <div class="mt-5 bg-white dark:bg-stone-900 p-4 rounded-2xl shadow-xs border border-stone-200 dark:border-stone-800">
        <div class="flex justify-between font-bold text-lg">
          <span>Order Total</span>
          <span class="text-amber-800 dark:text-amber-400">$${getCartTotal()}</span>
        </div>
      </div>

      <div class="fixed bottom-0 left-0 right-0 p-3.5 bg-white/95 backdrop-blur dark:bg-stone-900/95 border-t border-stone-200 dark:border-stone-800 z-30 flex justify-center">
        <div class="w-full max-w-2xl flex gap-2.5">
          <button type="button" onclick="Router.navigate('shop')" class="flex-1 bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 py-3 rounded-xl font-bold text-sm transition-colors">Add More</button>
          <button type="button" onclick="handleCartCheckout()" class="flex-[2] bg-amber-700 hover:bg-amber-800 text-white py-3 rounded-xl font-bold text-sm transition-colors shadow-md">Proceed to Checkout</button>
        </div>
      </div>
    </div>
  `;
}

export async function handleCartCheckout() {
  const { shop } = await loadShopData();
  if (!isShopOpen(shop)) {
    customAlert('Sorry, the bakery is currently closed for new orders.');
    return window.Router.navigate('shop');
  }

  if (shop && shop.shopType === 'retail') {
    showLoading(true, 'Creating walk-in order...');
    try {
      const orderId = getCheckoutOrderId();
      const res = await apiCall('SUBMIT_ORDER', {
        order: {
          orderId,
          customerName: 'Walk-in Customer',
          contact: '',
          email: '',
          fulfilmentMethod: 'Self-Collection',
          deliveryAddress: '',
          preferredDate: '',
          specialRequests: '',
          cart: State.cart,
          totalAmount: parseFloat(getCartTotal()),
          paymentProofBase64: null,
          mimeType: null
        }
      }, true);

      const finalAmount = res.totalAmount !== undefined ? Number(res.totalAmount).toFixed(2) : getCartTotal();
      const pending = getPendingOrders().filter((p) => p.orderId !== res.orderId);
      pending.push({
        orderId: res.orderId,
        orderToken: res.orderToken || '',
        email: '',
        contact: '',
        name: 'Walk-in Customer',
        amount: finalAmount,
        cart: res.items || State.cart,
        date: Date.now()
      });
      savePendingOrders(pending);
      State.cart = [];
      updateCartCount();
      saveState();
      window.Router.navigate('payment', { orderId: res.orderId, email: '', amount: finalAmount, name: 'Walk-in Customer' });
    } finally {
      showLoading(false);
    }
  } else {
    window.Router.navigate('checkout');
  }
}

export async function renderCheckout(container) {
  const { shop } = await loadShopData();
  if (State.cart.length === 0) return window.Router.navigate('shop');
  getCheckoutOrderId();

  const allowDelivery = shop?.allowDelivery !== false;

  container.innerHTML = `
    <div class="p-3 sm:p-4 fade-in pb-12 max-w-2xl mx-auto">
      <h2 class="text-2xl font-display font-bold mb-4">Checkout</h2>

      <div class="bg-amber-50/70 dark:bg-stone-900 border border-amber-200 dark:border-stone-800 rounded-2xl p-4 mb-4 text-sm">
        <div class="flex justify-between font-bold mb-1.5">
          <span>Order Summary (${State.cart.reduce((s, i) => s + i.qty, 0)} items)</span>
          <span class="text-amber-800 dark:text-amber-400">$${getCartTotal()}</span>
        </div>
        <p class="text-xs text-stone-600 dark:text-stone-400">${State.cart.map((i) => `${i.qty}x ${escapeHTML(i.name)}`).join(' · ')}</p>
      </div>

      <form id="checkoutForm" onsubmit="handleOrderSubmit(event)" class="space-y-4">
        <div class="bg-white dark:bg-stone-900 p-5 rounded-2xl shadow-xs border border-stone-200 dark:border-stone-800 space-y-3.5">
          <h3 class="font-display font-bold text-base border-b border-stone-200 dark:border-stone-800 pb-2">1. Contact Details</h3>
          <div>
            <label for="custName" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Full Name *</label>
            <input type="text" id="custName" required placeholder="e.g. Sarah Lim" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="custPhone" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">WhatsApp Number *</label>
              <input type="tel" id="custPhone" required pattern="^[0-9+\\s\\-]{8,15}$" placeholder="e.g. 91234567" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
            </div>
            <div>
              <label for="custEmail" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Email Address *</label>
              <input type="email" id="custEmail" required placeholder="you@example.com" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
            </div>
          </div>

          <h3 class="font-display font-bold text-base border-b border-stone-200 dark:border-stone-800 pb-2 pt-2">2. Collection &amp; Bake Preferences</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label for="fulfilmentMethod" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Fulfilment Method</label>
              <select id="fulfilmentMethod" onchange="handleFulfilmentChange()" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
                <option value="Self-Collection">Self-Collection</option>
                ${allowDelivery ? '<option value="Delivery">Delivery</option>' : ''}
              </select>
            </div>
            <div>
              <label for="preferredDate" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Preferred Bake / Pickup Date</label>
              <input type="date" id="preferredDate" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600">
            </div>
          </div>

          <div id="deliveryAddressWrap" class="hidden">
            <label for="deliveryAddress" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Delivery Address *</label>
            <textarea id="deliveryAddress" rows="2" placeholder="Block, street, unit number, postal code" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600"></textarea>
          </div>

          <div>
            <label for="specialRequests" class="block text-xs font-bold text-stone-600 dark:text-stone-400 uppercase mb-1">Special Requests / Dietary Notes (Optional)</label>
            <textarea id="specialRequests" rows="2" placeholder="e.g. Nut allergy, gift note, preferred pickup time" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600"></textarea>
          </div>
        </div>

        <button type="submit" id="submitOrderBtn" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-3.5 rounded-xl font-bold shadow-md transition-colors text-base">
          Place Order &amp; Proceed to PayNow
        </button>
      </form>
    </div>
  `;
}

export function handleFulfilmentChange() {
  const sel = document.getElementById('fulfilmentMethod')?.value;
  const wrap = document.getElementById('deliveryAddressWrap');
  const inp = document.getElementById('deliveryAddress');
  if (!wrap || !inp) return;
  const isDelivery = sel === 'Delivery';
  wrap.classList.toggle('hidden', !isDelivery);
  inp.required = isDelivery;
  if (!isDelivery) inp.value = '';
}

export async function handleOrderSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('custName').value.trim();
  const phone = document.getElementById('custPhone').value.trim();
  const email = document.getElementById('custEmail').value.trim();
  const fulfilmentMethod = document.getElementById('fulfilmentMethod').value;
  const deliveryAddress = document.getElementById('deliveryAddress')?.value.trim() || '';
  const preferredDate = document.getElementById('preferredDate')?.value || '';
  const specialRequests = document.getElementById('specialRequests')?.value.trim() || '';

  const orderId = getCheckoutOrderId();

  const res = await apiCall('SUBMIT_ORDER', {
    order: {
      orderId,
      customerName: name,
      contact: phone,
      email,
      fulfilmentMethod,
      deliveryAddress,
      preferredDate,
      specialRequests,
      cart: State.cart,
      totalAmount: parseFloat(getCartTotal()),
      paymentProofBase64: null,
      mimeType: null
    }
  });

  const finalAmount = res.totalAmount !== undefined ? Number(res.totalAmount).toFixed(2) : getCartTotal();
  const pendingOrders = getPendingOrders().filter((p) => p.orderId !== res.orderId);
  pendingOrders.push({
    orderId: res.orderId,
    orderToken: res.orderToken || '',
    email,
    contact: phone,
    name,
    amount: finalAmount,
    cart: res.items || State.cart,
    date: Date.now()
  });
  savePendingOrders(pendingOrders);

  State.cart = [];
  updateCartCount();
  saveState();

  window.Router.navigate('payment', { orderId: res.orderId, email, amount: finalAmount, name });
}

export async function renderPaymentPage(container, params) {
  const { shop } = await loadShopData();
  const po = getPendingOrders().find((p) => p.orderId === params.orderId);
  const isRetail = shop?.shopType === 'retail';
  const supportPhone = (shop?.supportWhatsApp || '').trim();
  const waUrl = buildSupportWhatsAppUrl(supportPhone, params.orderId, params.name || '', shop?.shopName);

  const summaryHtml = po?.cart?.length ? `
    <div class="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-4 rounded-2xl mb-4 shadow-xs">
      <h3 class="font-bold mb-2 text-xs uppercase tracking-wider text-stone-500 dark:text-stone-400">Order Summary</h3>
      <ul class="text-sm space-y-1 mb-2.5 text-stone-800 dark:text-stone-200">
        ${po.cart.map((i) => `<li>${i.qty}x ${escapeHTML(i.name)}</li>`).join('')}
      </ul>
      <p class="font-bold text-stone-900 dark:text-white border-t border-stone-200 dark:border-stone-800 pt-2">Total: <span class="text-amber-800 dark:text-amber-400">$${parseFloat(po.amount).toFixed(2)}</span></p>
    </div>
  ` : '';

  container.innerHTML = `
    <div class="p-3 sm:p-4 fade-in pb-12 max-w-4xl mx-auto">
      <h2 class="text-2xl font-display font-bold mb-4">Complete PayNow Payment</h2>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
        <div>
          <div class="bg-amber-50 dark:bg-amber-950/30 p-3.5 mb-4 rounded-2xl border border-amber-200 dark:border-amber-800 text-sm text-amber-950 dark:text-amber-200">
            <i class="fas fa-info-circle mr-1 text-amber-700 dark:text-amber-400"></i>
            Scan or download the PayNow QR code below, complete transfer with reference <strong class="font-mono">${escapeHTML(params.orderId)}</strong>, and upload your screenshot to confirm your order.
          </div>
          ${summaryHtml}
        </div>

        <form id="paymentForm" class="space-y-4">
          <div class="bg-white dark:bg-stone-900 border-2 border-purple-700/80 dark:border-purple-600 p-5 rounded-2xl shadow-xs">
            <h3 class="font-bold mb-1">PayNow Transfer</h3>
            <p class="text-xs text-stone-500 dark:text-stone-400 mb-4">Scan using your banking app.</p>

            <div class="flex flex-col sm:flex-row items-center gap-4">
              <div class="flex flex-col items-center gap-2 shrink-0">
                ${shop?.paynowNumber
                  ? `<canvas id="qrCanvas" class="w-36 h-36 bg-white p-1.5 rounded-xl border border-stone-200 shadow-xs"></canvas>
                     <button type="button" id="downloadQrBtn" class="w-full inline-flex items-center justify-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-300 dark:border-purple-700 px-3 py-1.5 rounded-lg transition-colors">
                       <i class="fas fa-download text-[11px]"></i> Download QR
                     </button>`
                  : `<div class="w-36 h-36 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-xs text-stone-500 text-center p-2">PayNow UEN / Number not configured yet</div>`
                }
              </div>
              <div class="space-y-1.5 text-center sm:text-left">
                <p class="text-sm">Amount: <span class="text-2xl font-bold text-purple-700 dark:text-purple-400">$${escapeHTML(params.amount)}</span></p>
                <p class="text-sm break-all">PayNow To: <span class="font-mono font-bold">${escapeHTML(shop?.paynowNumber || 'Not Set')}</span></p>
                <p class="text-xs bg-purple-100 dark:bg-purple-950/70 text-purple-900 dark:text-purple-200 px-2.5 py-1 rounded-lg inline-block break-all">Ref: <span class="font-mono font-bold">${escapeHTML(params.orderId)}</span></p>
              </div>
            </div>

            <div class="mt-5">
              <label for="paymentProof" class="block text-xs font-extrabold text-amber-800 dark:text-amber-400 uppercase mb-1.5">${isRetail ? 'Upload Payment Screenshot (Optional)' : 'Upload Payment Screenshot *'}</label>
              <input type="file" id="paymentProof" accept="image/*" ${isRetail ? '' : 'required'} class="w-full text-sm file:mr-3 file:py-1.5 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-amber-100 file:text-amber-900 hover:file:bg-amber-200 dark:file:bg-stone-800 dark:file:text-stone-200">
            </div>

            ${isRetail ? `
              <div class="mt-4 pt-3 border-t border-stone-200 dark:border-stone-800">
                <label for="retailEmail" class="block text-xs font-bold uppercase text-stone-600 dark:text-stone-400 mb-1">Email Receipt (Optional)</label>
                <input type="email" id="retailEmail" placeholder="you@example.com" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-950 text-sm">
              </div>
            ` : ''}
          </div>

          <button type="submit" id="submitPaymentBtn" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3.5 rounded-xl font-bold shadow-md transition-colors">
            ${isRetail ? 'Confirm Order' : 'Submit Payment Screenshot'}
          </button>

          ${waUrl ? `
            <div class="p-3 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-400 flex flex-wrap items-center justify-between gap-2">
              <span>Need help or want to modify/cancel?</span>
              <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors">
                <i class="fab fa-whatsapp"></i> WhatsApp Us
              </a>
            </div>
          ` : ''}
        </form>
      </div>
    </div>
  `;

  document.getElementById('downloadQrBtn')?.addEventListener('click', () => {
    window.downloadQRCode(params.orderId, params.amount, shop?.paynowNumber || '');
  });
  document.getElementById('paymentForm').onsubmit = (e) => handlePaymentSubmit(e, params.orderId, params.name || '', params.email || '');

  if (shop?.paynowNumber) {
    await renderQR(shop.paynowNumber, params.amount, params.orderId);
  }
}

export async function handlePaymentSubmit(e, orderId, name, emailParam) {
  e.preventDefault();
  const fileInput = document.getElementById('paymentProof');
  const retailEmailInput = document.getElementById('retailEmail');
  const po = getPendingOrders().find((p) => p.orderId === orderId);
  let email = emailParam;
  if (retailEmailInput && retailEmailInput.value.trim()) email = retailEmailInput.value.trim();

  let paymentProofBase64 = null;
  let mimeType = null;
  if (fileInput && fileInput.files.length > 0) {
    try {
      const compressed = await compressImage(fileInput.files[0], 1000);
      paymentProofBase64 = compressed.base64;
      mimeType = compressed.mimeType;
    } catch (err) {
      customAlert(err.message);
      return;
    }
  }

  const res = await apiCall('UPDATE_ORDER_PROOF', {
    orderId,
    customerName: name || po?.name || '',
    email: email || po?.email || '',
    contact: po?.contact || '',
    orderToken: po?.orderToken || '',
    paymentProofBase64,
    mimeType
  });

  sessionStorage.removeItem('ahb_currentOrderRef');
  savePendingOrders(getPendingOrders().filter((p) => p.orderId !== orderId));

  const finalRecipient = res.recipient || email || po?.email || '';
  window.Router.navigate('success', { orderId, email: finalRecipient, emailStatus: res.emailStatus || 'Not Sent' });
}

export async function renderSuccess(container, params) {
  const { shop } = await loadShopData();
  const emailSent = params.emailStatus === 'Sent';
  const socialBar = renderSocialLinksBarHtml(shop);

  container.innerHTML = `
    <div class="p-6 fade-in flex flex-col items-center justify-center min-h-[60vh] text-center max-w-lg mx-auto">
      <div class="bg-emerald-100 dark:bg-emerald-950/70 p-4 rounded-full mb-4 border border-emerald-200 dark:border-emerald-800">
        <i class="fas fa-check text-3xl text-emerald-600 dark:text-emerald-400"></i>
      </div>
      <h2 class="text-2xl font-display font-bold mb-2">Thank You for Your Order!</h2>
      <p class="mb-3 text-sm">Order Reference: <span class="font-mono font-bold text-amber-800 dark:text-amber-400">${escapeHTML(params.orderId)}</span></p>
      ${params.email ? `<p class="text-xs mb-6 ${emailSent ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-stone-500 dark:text-stone-400'}">${emailSent ? `Confirmation email sent to ${escapeHTML(params.email)}` : `Order recorded for ${escapeHTML(params.email)}`}</p>` : ''}

      ${socialBar ? `
        <div class="mb-6 p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 w-full">
          <p class="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">Follow Us for Bake Drops &amp; Updates</p>
          <div class="flex justify-center">${socialBar}</div>
        </div>
      ` : ''}

      <div class="flex gap-3">
        <button type="button" onclick="Router.navigate('my_orders')" class="px-5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 font-bold text-sm hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors">Track My Order</button>
        <button type="button" onclick="Router.navigate('shop')" class="px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-sm transition-colors">Back to Bakery</button>
      </div>
    </div>
  `;
}

function openCustomerEditOrderModal(order, creds, onSaved) {
  document.getElementById('custEditOrderModal')?.remove();

  const itemsMap = new Map();
  (order.catalog || []).forEach((p) => {
    itemsMap.set(p.name.toLowerCase(), { id: p.id, name: p.name, price: Number(p.price), isAvailable: p.isAvailable !== false, prevQty: 0, qty: 0 });
  });
  (order.items || []).forEach((i) => {
    const key = String(i.name || '').toLowerCase();
    const existing = itemsMap.get(key);
    if (existing) {
      existing.prevQty = Number(i.qty || 0);
      existing.qty = Number(i.qty || 0);
    } else {
      itemsMap.set(key, { id: '', name: i.name, price: Number(i.price || 0), isAvailable: false, prevQty: Number(i.qty || 0), qty: Number(i.qty || 0) });
    }
  });
  const editableItems = Array.from(itemsMap.values());
  const calcTotal = () => editableItems.reduce((sum, it) => sum + it.price * it.qty, 0);

  const div = document.createElement('div');
  div.id = 'custEditOrderModal';
  div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
  const closeModal = () => div.remove();
  div.addEventListener('click', (e) => { if (e.target === div) closeModal(); });

  div.innerHTML = `
    <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-5 rounded-2xl shadow-2xl max-w-lg w-full border border-stone-200 dark:border-stone-800 max-h-[88vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-3 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div>
          <h3 class="text-base font-display font-bold">Edit Your Order</h3>
          <p class="text-xs text-stone-500 font-mono">${escapeHTML(order.orderId)}</p>
        </div>
        <button type="button" id="ce-close" class="text-stone-400 hover:text-stone-700 text-xl leading-none px-1">&times;</button>
      </div>

      <form id="custEditOrderForm" class="space-y-3 mt-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Full Name *</label>
            <input type="text" id="ce-customer" required value="${escapeHTML(order.customer)}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Fulfilment</label>
            <select id="ce-fulfilment" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
              <option value="Self-Collection" ${order.fulfilmentMethod !== 'Delivery' ? 'selected' : ''}>Self-Collection</option>
              <option value="Delivery" ${order.fulfilmentMethod === 'Delivery' ? 'selected' : ''}>Delivery</option>
            </select>
          </div>
        </div>
        <div id="ce-addrWrap" class="${order.fulfilmentMethod === 'Delivery' ? '' : 'hidden'}">
          <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Delivery Address</label>
          <input type="text" id="ce-address" value="${escapeHTML(order.deliveryAddress || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Preferred Date</label>
            <input type="date" id="ce-prefDate" value="${escapeHTML(order.preferredDate || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
          </div>
          <div>
            <label class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Special Requests</label>
            <input type="text" id="ce-notes" value="${escapeHTML(order.specialRequests || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
          </div>
        </div>

        <div class="pt-1">
          <p class="text-xs font-bold uppercase text-stone-500 mb-1.5">Baked Goods</p>
          <div class="divide-y divide-stone-200 dark:divide-stone-800 max-h-52 overflow-y-auto border-y border-stone-200 dark:border-stone-800">
            ${editableItems.map((it, idx) => `
              <div class="py-2 flex items-center justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-semibold truncate">${escapeHTML(it.name)} ${!it.isAvailable ? '<span class="text-[10px] font-bold text-red-500">(Sold Out)</span>' : ''}</p>
                  <p class="text-xs text-stone-500">$${it.price.toFixed(2)}</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" data-idx="${idx}" class="ce-dec w-7 h-7 rounded-md bg-stone-200 dark:bg-stone-800 font-bold text-sm">-</button>
                  <span id="ce-qty-${idx}" class="w-7 text-center text-sm font-bold">${it.qty}</span>
                  <button type="button" data-idx="${idx}" class="ce-inc w-7 h-7 rounded-md bg-stone-200 dark:bg-stone-800 font-bold text-sm">+</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="flex items-center justify-between pt-2">
          <span class="text-sm font-bold">Total: <span id="ce-total" class="text-amber-700 dark:text-amber-400">$${calcTotal().toFixed(2)}</span></span>
          <div class="flex gap-2">
            <button type="button" id="ce-cancel" class="px-3.5 py-2 rounded-lg text-xs font-bold bg-stone-100 dark:bg-stone-800">Cancel</button>
            <button type="submit" class="px-4 py-2 rounded-lg text-xs font-bold bg-amber-700 hover:bg-amber-800 text-white">Save Changes</button>
          </div>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(div);
  div.querySelector('#ce-close').onclick = closeModal;
  div.querySelector('#ce-cancel').onclick = closeModal;
  div.querySelector('#ce-fulfilment').onchange = (ev) => {
    div.querySelector('#ce-addrWrap').classList.toggle('hidden', ev.target.value !== 'Delivery');
  };

  const refreshTotal = () => { div.querySelector('#ce-total').textContent = `$${calcTotal().toFixed(2)}`; };
  div.querySelectorAll('.ce-dec').forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.idx);
      editableItems[idx].qty = Math.max(0, editableItems[idx].qty - 1);
      div.querySelector(`#ce-qty-${idx}`).textContent = String(editableItems[idx].qty);
      refreshTotal();
    };
  });
  div.querySelectorAll('.ce-inc').forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.idx);
      const item = editableItems[idx];
      if (!item.isAvailable && item.qty >= item.prevQty) {
        showToast(`"${item.name}" is sold out`, 'warning');
        return;
      }
      item.qty += 1;
      div.querySelector(`#ce-qty-${idx}`).textContent = String(item.qty);
      refreshTotal();
    };
  });

  div.querySelector('#custEditOrderForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const selectedItems = editableItems.filter((i) => i.qty > 0).map((i) => ({ id: i.id, name: i.name, qty: i.qty }));
    if (selectedItems.length === 0) {
      customAlert('Your order must contain at least one item.');
      return;
    }
    try {
      const res = await apiCall('CUSTOMER_EDIT_ORDER', {
        orderId: order.orderId,
        email: creds.email,
        contact: creds.contact,
        orderToken: order.orderToken,
        updatedData: {
          customer: div.querySelector('#ce-customer').value.trim(),
          fulfilmentMethod: div.querySelector('#ce-fulfilment').value,
          deliveryAddress: div.querySelector('#ce-address').value.trim(),
          preferredDate: div.querySelector('#ce-prefDate').value,
          specialRequests: div.querySelector('#ce-notes').value.trim(),
          items: selectedItems
        }
      });

      const pending = getPendingOrders();
      const pIdx = pending.findIndex((p) => p.orderId === order.orderId);
      if (pIdx > -1) {
        pending[pIdx].name = res.customer;
        pending[pIdx].amount = Number(res.total).toFixed(2);
        pending[pIdx].cart = res.items;
        savePendingOrders(pending);
      }

      closeModal();
      showToast('Order updated!', 'success');
      if (typeof onSaved === 'function') await onSaved();
    } catch {}
  };
}

export async function renderMyOrdersPage(container) {
  const { shop } = await loadShopData();
  const shopName = shop?.shopName || 'homebody bakery';

  let savedCreds = { email: '', contact: '' };
  try {
    const parsed = JSON.parse(sessionStorage.getItem('ahb_myOrdersCreds') || '{}');
    if (parsed.email) savedCreds.email = parsed.email;
    if (parsed.contact) savedCreds.contact = parsed.contact;
  } catch {}

  container.innerHTML = `
    <div class="p-3 sm:p-4 fade-in pb-12 max-w-2xl mx-auto">
      <div class="mb-4">
        <p class="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">${escapeHTML(shopName)}</p>
        <h2 class="text-2xl font-display font-bold">My Orders</h2>
        <p class="text-xs text-stone-600 dark:text-stone-400 mt-0.5">Enter the email and WhatsApp number used at checkout to check order status, upload PayNow proof, or edit unpaid orders.</p>
      </div>

      <form id="myOrdersLookupForm" class="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-xs mb-5 space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="myOrdersEmail" class="block text-[11px] font-bold uppercase text-stone-500 mb-1">Email Address</label>
            <input type="email" id="myOrdersEmail" required value="${escapeHTML(savedCreds.email)}" placeholder="you@example.com" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950 focus:outline-none focus:ring-2 focus:ring-amber-600">
          </div>
          <div>
            <label for="myOrdersPhone" class="block text-[11px] font-bold uppercase text-stone-500 mb-1">WhatsApp Number</label>
            <input type="tel" id="myOrdersPhone" required value="${escapeHTML(savedCreds.contact)}" placeholder="e.g. 91234567" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950 focus:outline-none focus:ring-2 focus:ring-amber-600">
          </div>
        </div>
        <button type="submit" id="myOrdersSearchBtn" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-2.5 rounded-xl font-bold text-sm transition-colors">Find My Orders</button>
      </form>

      <div id="myOrdersResults"></div>
    </div>
  `;

  const resultsBox = document.getElementById('myOrdersResults');
  const form = document.getElementById('myOrdersLookupForm');

  const runLookup = async (email, contact) => {
    const btn = document.getElementById('myOrdersSearchBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Searching...'; }
    try {
      const data = await apiCall('LOOKUP_MY_ORDERS', { email, contact, _silent: true }, true);
      sessionStorage.setItem('ahb_myOrdersCreds', JSON.stringify({ email, contact }));
      const orders = data?.orders || [];

      if (orders.length === 0) {
        resultsBox.innerHTML = `
          <div class="p-6 text-center rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 text-sm text-stone-600 dark:text-stone-400">
            No orders found matching <strong>${escapeHTML(email)}</strong> and <strong>${escapeHTML(contact)}</strong>.
          </div>
        `;
        return;
      }

      resultsBox.innerHTML = `
        <p class="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2.5">${orders.length} ${orders.length === 1 ? 'Order' : 'Orders'} Found</p>
        <div class="space-y-3">
          ${orders.map((o, idx) => {
            const waUrl = buildSupportWhatsAppUrl(o.supportWhatsApp || shop?.supportWhatsApp, o.orderId, o.customer, shopName);
            const dateStr = o.date ? new Date(o.date).toLocaleDateString() : '';
            const payBadge = o.paymentConfirmed
              ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Payment Confirmed</span>'
              : (o.hasReceipt
                ? '<span class="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300">Receipt Uploaded</span>'
                : '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">Awaiting Payment</span>');
            const statusBadge = o.status === 'Collected'
              ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">Collected / Fulfilled</span>'
              : '<span class="px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300">Preparing</span>';

            return `
              <div class="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-xs space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <h3 class="font-mono font-bold text-sm text-stone-900 dark:text-white">${escapeHTML(o.orderId)}</h3>
                    <p class="text-xs text-stone-500">${escapeHTML(o.customer)}${dateStr ? ` &middot; ${escapeHTML(dateStr)}` : ''}</p>
                  </div>
                  <span class="font-bold text-lg text-amber-800 dark:text-amber-400">$${Number(o.total).toFixed(2)}</span>
                </div>
                <div class="flex flex-wrap gap-1.5 text-[11px] font-bold">
                  ${payBadge}
                  ${statusBadge}
                  <span class="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300">${escapeHTML(o.fulfilmentMethod || 'Self-Collection')}</span>
                </div>
                <ul class="text-xs text-stone-700 dark:text-stone-300 list-disc pl-4 space-y-0.5 bg-stone-50 dark:bg-stone-950/50 p-2.5 rounded-xl border border-stone-200 dark:border-stone-800">
                  ${(o.items || []).map((i) => `<li>${i.qty}x ${escapeHTML(i.name)} — $${Number(i.total).toFixed(2)}</li>`).join('')}
                </ul>
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  ${o.canEdit ? `<button type="button" data-ord-idx="${idx}" class="cust-edit-btn px-3.5 py-1.5 rounded-lg text-xs font-bold bg-stone-900 hover:bg-black text-white dark:bg-white dark:text-stone-950 transition-colors"><i class="fas fa-edit mr-1"></i>Edit Order</button>` : ''}
                  ${o.canUploadProof ? `<button type="button" data-ord-idx="${idx}" class="cust-pay-btn px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"><i class="fas fa-qrcode mr-1"></i>${o.hasReceipt ? 'Update Receipt' : 'PayNow / Upload Receipt'}</button>` : ''}
                  ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 font-bold text-xs border border-emerald-200 dark:border-emerald-800"><i class="fab fa-whatsapp"></i> WhatsApp</a>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;

      resultsBox.querySelectorAll('.cust-edit-btn').forEach((b) => {
        b.onclick = () => openCustomerEditOrderModal(orders[Number(b.dataset.ordIdx)], { email, contact }, () => runLookup(email, contact));
      });
      resultsBox.querySelectorAll('.cust-pay-btn').forEach((b) => {
        b.onclick = () => {
          const ord = orders[Number(b.dataset.ordIdx)];
          if (!ord) return;
          const pending = getPendingOrders().filter((p) => p.orderId !== ord.orderId);
          pending.push({
            orderId: ord.orderId,
            orderToken: ord.orderToken,
            email: ord.email || email,
            contact: ord.contact || contact,
            name: ord.customer || '',
            amount: Number(ord.total).toFixed(2),
            cart: ord.items || [],
            date: Date.now()
          });
          savePendingOrders(pending);
          window.Router.navigate('payment', { orderId: ord.orderId, email: ord.email || email, amount: Number(ord.total).toFixed(2), name: ord.customer || '' });
        };
      });
    } catch (err) {
      resultsBox.innerHTML = `<div class="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">${escapeHTML(err.message)}</div>`;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Find My Orders'; }
    }
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    runLookup(document.getElementById('myOrdersEmail').value.trim(), document.getElementById('myOrdersPhone').value.trim());
  };

  if (savedCreds.email && savedCreds.contact) {
    runLookup(savedCreds.email, savedCreds.contact);
  }
}

export async function verifyPendingOrders() {
  const pendingOrders = getPendingOrders();
  if (pendingOrders.length === 0) return;
  try {
    const paidMap = await apiCall('CHECK_PENDING_ORDERS', { orders: pendingOrders.map((p) => ({ orderId: p.orderId })), _silent: true }, true);
    if (!paidMap) return;
    const remaining = pendingOrders.filter((p) => !paidMap[p.orderId]);
    if (remaining.length !== pendingOrders.length) {
      savePendingOrders(remaining);
      if (State.currentView === 'shop') {
        renderShop(document.getElementById('app-container'));
      }
    }
  } catch {}
}
