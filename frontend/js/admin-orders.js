import { State, escapeHTML, getPendingOrders, savePendingOrders, compressImage } from './state.js';
import { apiCall } from './api.js';
import {
  customAlert,
  customConfirm,
  showLoading,
  showToast,
  paymentConfirmPrompt,
  editConfirmPrompt,
  exportConfirmPrompt
} from './ui.js';

let searchDebounceTimer = null;

function findOrderCard(orderId) {
  return Array.from(document.querySelectorAll('.order-card')).find((el) => el.dataset.id === orderId) || null;
}

function updateBadgeStyles(el, active) {
  if (!el) return;
  el.className = active
    ? 'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-all shadow-xs bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-600'
    : 'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-all shadow-xs bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700/60';
}

export function refreshSummaryPanel() {
  const el = document.getElementById('panel-summary');
  if (el) el.innerHTML = renderBakingSummaryHtml(State.ordersCache, State.products);
}

export function renderOrdersPanelHtml(orders) {
  return `
    <div class="mb-2.5 flex items-center gap-2">
      <div class="relative flex-1 min-w-0">
        <i class="fas fa-search absolute left-3 top-3 text-stone-400 text-xs"></i>
        <input type="text" id="orderSearch" oninput="debouncedFilterAdminOrders()" placeholder="Search name, phone, ID..." class="w-full pl-8 pr-8 py-2 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-white dark:bg-stone-950 focus:outline-none focus:ring-2 focus:ring-amber-600">
        <button type="button" id="orderSearchClearBtn" onclick="document.getElementById('orderSearch').value=''; filterAdminOrders();" class="hidden absolute right-2.5 top-2.5 text-stone-400 hover:text-stone-900 dark:hover:text-white" title="Clear"><i class="fas fa-times text-xs"></i></button>
      </div>
      <button type="button" onclick="toggleOrdersFilterDrawer()" class="relative shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-bold">
        <i class="fas fa-sliders-h text-[11px]"></i> Filter
        <span id="ordersFilterActiveDot" class="hidden w-2 h-2 rounded-full bg-amber-600"></span>
      </button>
    </div>

    <div id="ordersFilterDrawer" class="hidden mb-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 space-y-2.5">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select id="orderFilter" onchange="filterAdminOrders()" class="p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs font-medium bg-white dark:bg-stone-900">
          <option value="all">Status: All</option>
          <option value="not_collected">Pending Fulfilment</option>
          <option value="collected">Collected / Fulfilled</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Unpaid</option>
          <option value="has_receipt">Has Receipt</option>
          <option value="no_receipt">Missing Receipt</option>
        </select>
        <select id="orderFulfilmentFilter" onchange="filterAdminOrders()" class="p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs font-medium bg-white dark:bg-stone-900">
          <option value="all">Fulfilment: All</option>
          <option value="Self-Collection">Self-Collection</option>
          <option value="Delivery">Delivery</option>
        </select>
        <select id="orderSort" onchange="sortAndRenderAdminOrders()" class="p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs font-medium bg-white dark:bg-stone-900">
          <option value="newest">Sort: Newest</option>
          <option value="oldest">Sort: Oldest</option>
          <option value="name">Sort: Name A–Z</option>
          <option value="amount">Sort: Highest $</option>
        </select>
      </div>
      <div class="flex items-center justify-between gap-2 pt-1 border-t border-stone-200 dark:border-stone-800">
        <div class="flex items-center gap-2">
          <button type="button" onclick="exportOrdersCsv()" class="px-2.5 py-1 rounded-md bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-[11px] font-bold"><i class="fas fa-file-csv text-emerald-600 mr-1"></i>CSV</button>
          <button type="button" onclick="printBakingChecklist()" class="px-2.5 py-1 rounded-md bg-white dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-[11px] font-bold"><i class="fas fa-print text-amber-700 mr-1"></i>Print</button>
        </div>
        <button type="button" onclick="resetOrdersFilters()" class="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline">Reset</button>
      </div>
    </div>

    <div id="ordersCounterText" class="mb-2.5 px-0.5 text-[11px] font-medium text-stone-500 dark:text-stone-400"></div>

    <div id="ordersList" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
      ${renderOrderList(orders)}
    </div>
  `;
}

export function toggleOrdersFilterDrawer() {
  document.getElementById('ordersFilterDrawer')?.classList.toggle('hidden');
}

export function resetOrdersFilters() {
  ['orderSearch', 'orderFilter', 'orderFulfilmentFilter', 'orderSort'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (id === 'orderSearch') el.value = '';
    else if (id === 'orderSort') el.value = 'newest';
    else el.value = 'all';
  });
  sortAndRenderAdminOrders();
}

export function renderOrderRemarkContent(orderId, remarks) {
  const safeId = escapeHTML(orderId);
  if (remarks && remarks.trim().length > 0) {
    return `
      <div class="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-lg p-2.5 text-xs">
        <div class="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-amber-200/70 dark:border-amber-900/40">
          <span class="font-bold text-[11px] text-amber-800 dark:text-amber-300 uppercase"><i class="fas fa-sticky-note mr-1"></i>Baker Notes</span>
          <div class="flex items-center gap-2">
            <button type="button" data-oid="${safeId}" onclick="startEditRemark(this.dataset.oid)" class="text-amber-700 dark:text-amber-400 font-semibold text-[11px] hover:underline">Edit</button>
            <button type="button" data-oid="${safeId}" onclick="deleteRemark(this.dataset.oid)" class="text-red-600 dark:text-red-400 font-semibold text-[11px] hover:underline">Delete</button>
          </div>
        </div>
        <div class="text-xs text-stone-800 dark:text-stone-200 break-words whitespace-pre-wrap">${escapeHTML(remarks)}</div>
      </div>
    `;
  }
  return `
    <button type="button" data-oid="${safeId}" onclick="startEditRemark(this.dataset.oid)" class="w-full text-xs font-semibold py-1.5 px-3 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 transition-colors">
      <i class="fas fa-plus text-[10px] mr-1"></i> Add Baker Remark
    </button>
  `;
}

export function renderOrderList(orders) {
  if (!orders || orders.length === 0) {
    return '<p class="text-sm text-stone-500 dark:text-stone-400 col-span-full py-6 text-center">No bakery orders yet.</p>';
  }
  return orders.map((o) => {
    const safeId = escapeHTML(o.orderId);
    const hasReceipt = Boolean(o.imageUrl && o.imageUrl !== 'No Image');
    const docs = Array.isArray(o.documents) ? o.documents : [];
    const cleanPhone = String(o.contact || '').replace(/\D/g, '');
    const waDigits = cleanPhone.length === 8 ? `65${cleanPhone}` : cleanPhone;

    return `
      <div class="border border-stone-200 dark:border-stone-800 p-4 rounded-2xl bg-stone-50/70 dark:bg-stone-950 order-card flex flex-col justify-between"
        data-id="${safeId}"
        data-search="${escapeHTML(`${o.customer} ${o.contact} ${o.orderId} ${o.remarks} ${o.deliveryAddress} ${o.specialRequests}`).toLowerCase()}"
        data-status="${escapeHTML(o.status || 'Pending')}"
        data-payment="${o.paymentConfirmed ? 'paid' : 'unpaid'}"
        data-receipt="${hasReceipt ? 'yes' : 'no'}"
        data-fulfilment="${escapeHTML(o.fulfilmentMethod || 'Self-Collection')}"
        data-total="${Number(o.total || 0)}">
        <div>
          <div class="flex justify-between items-start gap-2 mb-2.5">
            <div class="min-w-0 flex-1">
              <p class="font-bold text-base text-stone-900 dark:text-white break-words">${escapeHTML(o.customer || 'Walk-in')}</p>
              <p class="text-xs font-mono text-stone-500 break-all">${safeId}</p>
              <div class="flex flex-wrap gap-1 mt-1.5">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">${escapeHTML(o.fulfilmentMethod || 'Self-Collection')}</span>
                ${o.preferredDate ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200"><i class="far fa-calendar mr-1"></i>${escapeHTML(o.preferredDate)}</span>` : ''}
              </div>
              ${o.deliveryAddress ? `<p class="text-[11px] text-stone-600 dark:text-stone-400 mt-1"><i class="fas fa-truck mr-1 text-amber-700"></i>${escapeHTML(o.deliveryAddress)}</p>` : ''}
              ${o.specialRequests ? `<p class="text-[11px] text-amber-800 dark:text-amber-300 mt-1 italic"><i class="fas fa-comment-dots mr-1"></i>${escapeHTML(o.specialRequests)}</p>` : ''}
              ${cleanPhone ? `
                <div class="flex gap-1.5 mt-2">
                  <a href="https://wa.me/${waDigits}" target="_blank" rel="noopener noreferrer" class="bg-emerald-600 hover:bg-emerald-700 text-white w-8 h-8 rounded-lg flex items-center justify-center text-sm" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>
                  <a href="tel:+${waDigits}" class="bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 text-stone-800 dark:text-stone-200 w-8 h-8 rounded-lg flex items-center justify-center text-xs" title="Call"><i class="fas fa-phone-alt"></i></a>
                </div>` : ''}
            </div>
            <div class="flex flex-col items-end gap-2 shrink-0">
              <p class="font-bold text-amber-800 dark:text-amber-400 text-lg">$${Number(o.total || 0).toFixed(2)}</p>
              <label class="payment-badge inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${o.paymentConfirmed ? 'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-600' : 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700/60'}">
                <input type="checkbox" class="payment-cb w-4 h-4 accent-emerald-600" data-oid="${safeId}" ${o.paymentConfirmed ? 'checked' : ''} onchange="updateOrdPaymentStatus(this.dataset.oid, this.checked, this)">
                <span>PAID</span>
              </label>
            </div>
          </div>

          <ul class="text-xs text-stone-700 dark:text-stone-300 my-2.5 list-disc pl-4 space-y-0.5 bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-stone-200 dark:border-stone-800">
            ${(o.items || []).map((i) => `<li>${i.qty}x ${escapeHTML(i.name)}</li>`).join('')}
          </ul>

          <div class="remark-section my-2.5">${renderOrderRemarkContent(o.orderId, o.remarks || '')}</div>
        </div>

        <div class="flex flex-col gap-2.5 pt-2.5 border-t border-stone-200 dark:border-stone-800">
          <div class="flex items-center justify-between gap-2">
            <label class="collected-badge inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${o.status === 'Collected' ? 'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-600' : 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700/60'}">
              <input type="checkbox" class="collected-cb w-4 h-4 accent-emerald-600" data-oid="${safeId}" ${o.status === 'Collected' ? 'checked' : ''} onchange="updateOrdCollectedStatus(this.dataset.oid, this.checked, this)">
              <span>Fulfilled</span>
            </label>
            <div class="flex items-center gap-2.5">
              <button type="button" data-oid="${safeId}" onclick="adminResendEmail(this.dataset.oid)" class="text-stone-400 hover:text-amber-700" title="Resend Email"><i class="fas fa-envelope text-sm"></i></button>
              <button type="button" data-oid="${safeId}" onclick="adminEditOrderModal(this.dataset.oid)" class="text-stone-400 hover:text-amber-700" title="Edit Order"><i class="fas fa-edit text-sm"></i></button>
              <button type="button" data-oid="${safeId}" onclick="adminDeleteOrder(this.dataset.oid)" class="text-red-500 hover:text-red-700" title="Delete Order"><i class="fas fa-trash text-sm"></i></button>
            </div>
          </div>

          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              ${hasReceipt
                ? `<a href="${escapeHTML(o.imageUrl)}" target="_blank" rel="noopener noreferrer" class="text-xs text-amber-700 dark:text-amber-400 hover:underline font-bold"><i class="fas fa-file-invoice mr-1"></i>Receipt</a>`
                : '<span class="text-xs text-stone-400 italic">No Receipt</span>'
              }
              <button type="button" data-oid="${safeId}" onclick="adminOrderDocsModal(this.dataset.oid)" class="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-md bg-stone-200/70 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700">
                <i class="fas fa-paperclip text-[10px]"></i> Files ${docs.length > 0 ? `(+${docs.length})` : ''}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

export function debouncedFilterAdminOrders() {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(filterAdminOrders, 150);
}

export function sortAndRenderAdminOrders() {
  const sortMode = document.getElementById('orderSort')?.value || 'newest';
  const sorted = State.ordersCache.slice();
  if (sortMode === 'oldest') sorted.sort((a, b) => new Date(a.date) - new Date(b.date));
  else if (sortMode === 'name') sorted.sort((a, b) => String(a.customer || '').localeCompare(String(b.customer || '')));
  else if (sortMode === 'amount') sorted.sort((a, b) => (b.total || 0) - (a.total || 0));
  else sorted.sort((a, b) => new Date(b.date) - new Date(a.date));

  const listEl = document.getElementById('ordersList');
  if (listEl) {
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = renderOrderList(sorted);
    listEl.scrollTop = prevScroll;
  }
  filterAdminOrders();
}

export function filterAdminOrders() {
  const rawSearch = document.getElementById('orderSearch')?.value || '';
  const term = rawSearch.toLowerCase();
  document.getElementById('orderSearchClearBtn')?.classList.toggle('hidden', rawSearch.length === 0);
  const filter = document.getElementById('orderFilter')?.value || 'all';
  const fulf = document.getElementById('orderFulfilmentFilter')?.value || 'all';

  let visible = 0;
  let paidAmt = 0;
  let totalAmt = 0;
  let fulfilled = 0;

  document.querySelectorAll('.order-card').forEach((card) => {
    const matchesSearch = (card.getAttribute('data-search') || '').includes(term);
    const status = card.getAttribute('data-status');
    const payment = card.getAttribute('data-payment');
    const receipt = card.getAttribute('data-receipt');
    const fulfilment = card.getAttribute('data-fulfilment');
    const amount = parseFloat(card.getAttribute('data-total')) || 0;

    let ok = matchesSearch;
    if (filter === 'collected' && status !== 'Collected') ok = false;
    if (filter === 'not_collected' && status === 'Collected') ok = false;
    if (filter === 'paid' && payment !== 'paid') ok = false;
    if (filter === 'unpaid' && payment !== 'unpaid') ok = false;
    if (filter === 'has_receipt' && receipt !== 'yes') ok = false;
    if (filter === 'no_receipt' && receipt !== 'no') ok = false;
    if (fulf !== 'all' && fulfilment !== fulf) ok = false;

    card.style.display = ok ? 'flex' : 'none';
    if (ok) {
      visible += 1;
      totalAmt += amount;
      if (payment === 'paid') paidAmt += amount;
      if (status === 'Collected') fulfilled += 1;
    }
  });

  const dot = document.getElementById('ordersFilterActiveDot');
  if (dot) {
    const sortVal = document.getElementById('orderSort')?.value || 'newest';
    dot.classList.toggle('hidden', filter === 'all' && fulf === 'all' && sortVal === 'newest');
  }

  const counterEl = document.getElementById('ordersCounterText');
  if (counterEl) {
    const total = State.ordersCache.length;
    counterEl.innerHTML = `${visible === total ? `${total} orders` : `${visible}/${total} orders`} &middot; ${fulfilled} fulfilled &middot; <span class="text-emerald-600 dark:text-emerald-400 font-semibold">$${paidAmt.toFixed(2)}</span> / $${totalAmt.toFixed(2)} paid`;
  }
}

export function startEditRemark(orderId) {
  const card = findOrderCard(orderId);
  const container = card?.querySelector('.remark-section');
  if (!container) return;
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  const current = order?.remarks || '';
  const safeId = escapeHTML(orderId);
  container.innerHTML = `
    <div class="bg-stone-100 dark:bg-stone-900 border border-stone-300 dark:border-stone-700 rounded-lg p-2.5 text-xs">
      <textarea class="remark-input w-full p-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950" rows="2" placeholder="Baker notes (admin only)...">${escapeHTML(current)}</textarea>
      <div class="flex justify-end gap-2 mt-2">
        <button type="button" data-oid="${safeId}" onclick="cancelEditRemark(this.dataset.oid)" class="px-2.5 py-1 rounded-lg bg-stone-200 dark:bg-stone-800 font-semibold">Cancel</button>
        <button type="button" data-oid="${safeId}" onclick="saveRemark(this.dataset.oid)" class="px-3 py-1 rounded-lg bg-amber-700 text-white font-bold">Save</button>
      </div>
    </div>
  `;
  container.querySelector('.remark-input')?.focus();
}

export function cancelEditRemark(orderId) {
  const card = findOrderCard(orderId);
  const container = card?.querySelector('.remark-section');
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  if (container) container.innerHTML = renderOrderRemarkContent(orderId, order?.remarks || '');
}

export async function saveRemark(orderId) {
  const card = findOrderCard(orderId);
  const container = card?.querySelector('.remark-section');
  const input = container?.querySelector('.remark-input');
  if (!input) return;
  const next = input.value.trim();
  await apiCall('ADMIN_UPDATE_ORDER_REMARKS', { orderId, remarks: next }, true);
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  if (order) order.remarks = next;
  container.innerHTML = renderOrderRemarkContent(orderId, next);
  showToast('Remark saved', 'success');
}

export async function deleteRemark(orderId) {
  if (!await customConfirm('Delete this baker remark?')) return;
  await apiCall('ADMIN_UPDATE_ORDER_REMARKS', { orderId, remarks: '' }, true);
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  if (order) order.remarks = '';
  const container = findOrderCard(orderId)?.querySelector('.remark-section');
  if (container) container.innerHTML = renderOrderRemarkContent(orderId, '');
}

export async function updateOrdPaymentStatus(orderId, isConfirmed, checkboxElem) {
  let sendEmail = false;
  if (isConfirmed) {
    const result = await paymentConfirmPrompt();
    if (!result.confirm) {
      if (checkboxElem) checkboxElem.checked = false;
      return;
    }
    sendEmail = result.sendEmail;
  }

  const card = findOrderCard(orderId);
  const badge = card?.querySelector('.payment-badge');
  updateBadgeStyles(badge, isConfirmed);

  try {
    const res = await apiCall('ADMIN_UPDATE_ORDER_PAYMENT', { orderId, isConfirmed, sendEmail }, !sendEmail);
    if (isConfirmed) savePendingOrders(getPendingOrders().filter((p) => p.orderId !== orderId));
    const order = State.ordersCache.find((o) => o.orderId === orderId);
    if (order) order.paymentConfirmed = isConfirmed;
    if (card) card.setAttribute('data-payment', isConfirmed ? 'paid' : 'unpaid');
    filterAdminOrders();
    refreshSummaryPanel();
    if (sendEmail) {
      if (res?.emailStatus === 'Sent') showToast(`Payment confirmed & email sent`, 'success');
      else customAlert(`Payment confirmed, but email could not be sent:\n${res?.emailStatus || 'Unknown error'}`);
    }
  } catch {
    if (checkboxElem) checkboxElem.checked = !isConfirmed;
    updateBadgeStyles(badge, !isConfirmed);
  }
}

export async function updateOrdCollectedStatus(orderId, isChecked, checkboxElem) {
  const status = isChecked ? 'Collected' : 'Pending';
  const card = findOrderCard(orderId);
  const badge = card?.querySelector('.collected-badge');
  updateBadgeStyles(badge, isChecked);

  try {
    await apiCall('ADMIN_UPDATE_ORDER', { orderId, status }, true);
    const order = State.ordersCache.find((o) => o.orderId === orderId);
    if (order) order.status = status;
    if (card) card.setAttribute('data-status', status);
    filterAdminOrders();
    refreshSummaryPanel();
  } catch {
    if (checkboxElem) checkboxElem.checked = !isChecked;
    updateBadgeStyles(badge, !isChecked);
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.onload = (e) => resolve(e.target.result);
    reader.readAsDataURL(file);
  });
}

export function adminOrderDocsModal(orderId) {
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  if (!order) return;
  document.getElementById('orderDocsModal')?.remove();

  const div = document.createElement('div');
  div.id = 'orderDocsModal';
  div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
  const closeModal = () => div.remove();
  div.addEventListener('click', (e) => { if (e.target === div) closeModal(); });

  const renderBody = () => {
    const liveOrder = State.ordersCache.find((o) => o.orderId === orderId) || order;
    const hasReceipt = Boolean(liveOrder.imageUrl && liveOrder.imageUrl !== 'No Image');
    const docs = Array.isArray(liveOrder.documents) ? liveOrder.documents : [];

    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-5 rounded-2xl shadow-2xl max-w-md w-full border border-stone-200 dark:border-stone-800 max-h-[85vh] overflow-y-auto">
        <div class="flex items-start justify-between gap-2 pb-3 border-b border-stone-200 dark:border-stone-800">
          <div>
            <h3 class="text-base font-display font-bold">Order Receipt &amp; Files</h3>
            <p class="text-xs text-stone-500 font-mono">${escapeHTML(liveOrder.orderId)}</p>
          </div>
          <button type="button" id="odm-close" class="text-stone-400 hover:text-stone-700 text-xl leading-none px-1">&times;</button>
        </div>

        <div class="divide-y divide-stone-200 dark:divide-stone-800 my-2">
          <div class="py-2.5 flex items-center justify-between gap-2">
            <div>
              <p class="text-sm font-semibold">Payment Receipt</p>
              <p class="text-[11px] ${hasReceipt ? 'text-emerald-600' : 'text-stone-400'}">${hasReceipt ? 'Uploaded' : 'Not uploaded'}</p>
            </div>
            <div class="flex items-center gap-1.5">
              ${hasReceipt ? `<a href="${escapeHTML(liveOrder.imageUrl)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-800">View</a>` : ''}
              <button type="button" id="odm-upload-receipt" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-stone-900 text-white dark:bg-white dark:text-stone-950">${hasReceipt ? 'Replace' : 'Upload'}</button>
              ${hasReceipt ? '<button type="button" id="odm-del-receipt" class="p-1.5 text-red-500 text-xs"><i class="fas fa-trash-alt"></i></button>' : ''}
              <input type="file" id="odm-receipt-input" accept="image/*" class="hidden">
            </div>
          </div>

          ${docs.map((d) => `
            <div class="py-2.5 flex items-center justify-between gap-2">
              <p class="text-sm font-medium truncate flex-1">${escapeHTML(d.name || d.fileName || 'Document')}</p>
              <div class="flex items-center gap-1.5">
                <a href="${escapeHTML(d.url)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-800">View</a>
                <button type="button" data-doc-id="${escapeHTML(d.id)}" class="odm-del-doc p-1.5 text-red-500 text-xs"><i class="fas fa-trash-alt"></i></button>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="pt-3 border-t border-stone-200 dark:border-stone-800 flex items-center gap-2">
          <input type="text" id="odm-doc-label" placeholder="Attachment label (optional)" class="flex-1 px-3 py-2 border border-stone-300 dark:border-stone-700 rounded-lg text-xs bg-stone-50 dark:bg-stone-950">
          <button type="button" id="odm-add-doc" class="px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-700 text-white">Add File</button>
          <input type="file" id="odm-doc-input" accept="image/*,.pdf,.doc,.docx,.txt,.csv" class="hidden">
        </div>
      </div>
    `;

    div.querySelector('#odm-close').onclick = closeModal;
    const rInput = div.querySelector('#odm-receipt-input');
    div.querySelector('#odm-upload-receipt').onclick = () => rInput.click();
    rInput.onchange = async () => {
      const f = rInput.files?.[0];
      if (!f) return;
      showLoading(true, 'Uploading receipt...');
      try {
        const compressed = await compressImage(f, 1000);
        const res = await apiCall('ADMIN_UPDATE_RECEIPT', {
          orderId, customerName: liveOrder.customer, paymentProofBase64: compressed.base64, mimeType: compressed.mimeType, remove: false
        }, true);
        liveOrder.imageUrl = res.imageUrl;
        sortAndRenderAdminOrders();
        renderBody();
      } finally { showLoading(false); }
    };

    div.querySelector('#odm-del-receipt')?.addEventListener('click', async () => {
      if (!await customConfirm('Remove this payment receipt?')) return;
      await apiCall('ADMIN_UPDATE_RECEIPT', { orderId, remove: true });
      liveOrder.imageUrl = 'No Image';
      sortAndRenderAdminOrders();
      renderBody();
    });

    div.querySelectorAll('.odm-del-doc').forEach((btn) => {
      btn.onclick = async () => {
        if (!await customConfirm('Remove this attachment?')) return;
        const res = await apiCall('ADMIN_DELETE_ORDER_DOCUMENT', { orderId, docId: btn.dataset.docId });
        liveOrder.documents = res.documents || [];
        sortAndRenderAdminOrders();
        renderBody();
      };
    });

    const dInput = div.querySelector('#odm-doc-input');
    div.querySelector('#odm-add-doc').onclick = () => dInput.click();
    dInput.onchange = async () => {
      const f = dInput.files?.[0];
      if (!f) return;
      const label = div.querySelector('#odm-doc-label').value.trim() || f.name;
      showLoading(true, 'Uploading attachment...');
      try {
        let base64;
        let mimeType = f.type || 'application/octet-stream';
        if (mimeType.startsWith('image/')) {
          const c = await compressImage(f, 1200, true);
          base64 = c.base64;
          mimeType = c.mimeType;
        } else {
          base64 = await readFileAsDataUrl(f);
        }
        const res = await apiCall('ADMIN_ADD_ORDER_DOCUMENT', {
          orderId, customerName: liveOrder.customer, fileName: f.name, label, fileBase64: base64, mimeType
        }, true);
        liveOrder.documents = res.documents || [];
        sortAndRenderAdminOrders();
        renderBody();
      } finally { showLoading(false); }
    };
  };

  renderBody();
  document.body.appendChild(div);
}

export async function adminDeleteOrder(orderId) {
  if (!await customConfirm('Move this order to the "Deleted Orders" tab in Google Sheets?')) return;
  await apiCall('ADMIN_DELETE_ORDER', { orderId });
  State.ordersCache = State.ordersCache.filter((o) => o.orderId !== orderId);
  const tabBtn = document.getElementById('tab-orders');
  if (tabBtn) tabBtn.textContent = `Orders (${State.ordersCache.length})`;
  sortAndRenderAdminOrders();
  refreshSummaryPanel();
  showToast('Order moved to Deleted Orders', 'info');
}

export async function adminResendEmail(orderId) {
  if (!await customConfirm('Resend confirmation email to this customer?', { confirmText: 'Send Email', confirmTone: 'primary' })) return;
  const res = await apiCall('ADMIN_RESEND_EMAIL', { orderId });
  if (res?.emailStatus === 'Sent') showToast(`Email sent to ${res.recipient}`, 'success');
  else customAlert('Failed to send email: ' + (res?.emailStatus || 'Unknown error'));
}

export function adminEditOrderModal(orderId) {
  const order = State.ordersCache.find((o) => o.orderId === orderId);
  if (!order) return;
  document.getElementById('editOrderModal')?.remove();

  const itemsMap = new Map();
  (State.products || []).forEach((p) => itemsMap.set(p.name, { name: p.name, price: Number(p.price) }));
  (order.items || []).forEach((i) => { if (!itemsMap.has(i.name)) itemsMap.set(i.name, { name: i.name, price: Number(i.price) }); });
  const allProducts = Array.from(itemsMap.values());

  const div = document.createElement('div');
  div.id = 'editOrderModal';
  div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';

  div.innerHTML = `
    <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-2xl w-full border border-stone-200 dark:border-stone-800 max-h-[90vh] overflow-y-auto">
      <h3 class="text-lg font-display font-bold mb-4">Edit Order: ${escapeHTML(order.orderId)}</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Customer Name</label>
          <input type="text" id="eo-customer" value="${escapeHTML(order.customer)}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Phone</label>
          <input type="text" id="eo-contact" value="${escapeHTML(order.contact)}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Email</label>
          <input type="email" id="eo-email" value="${escapeHTML(order.email || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Fulfilment</label>
          <select id="eo-fulfilment" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
            <option value="Self-Collection" ${order.fulfilmentMethod !== 'Delivery' ? 'selected' : ''}>Self-Collection</option>
            <option value="Delivery" ${order.fulfilmentMethod === 'Delivery' ? 'selected' : ''}>Delivery</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Delivery Address</label>
          <input type="text" id="eo-address" value="${escapeHTML(order.deliveryAddress || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div>
          <label class="block text-xs font-bold text-stone-500 mb-1">Preferred Date</label>
          <input type="date" id="eo-prefDate" value="${escapeHTML(order.preferredDate || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div class="md:col-span-2">
          <label class="block text-xs font-bold text-stone-500 mb-1">Special Requests</label>
          <input type="text" id="eo-notes" value="${escapeHTML(order.specialRequests || '')}" class="w-full p-2 border border-stone-300 dark:border-stone-700 rounded-lg text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div class="md:col-span-2 mt-2">
          <label class="block text-xs font-bold uppercase text-stone-500 mb-1.5">Order Items</label>
          <div class="max-h-52 overflow-y-auto divide-y divide-stone-200 dark:divide-stone-800 border-y border-stone-200 dark:border-stone-800">
            ${allProducts.map((p) => {
              const existing = (order.items || []).find((i) => i.name === p.name);
              const qty = existing ? existing.qty : 0;
              return `
                <div class="flex justify-between items-center py-2">
                  <div><p class="text-sm font-bold">${escapeHTML(p.name)}</p><p class="text-xs text-stone-500">$${p.price.toFixed(2)}</p></div>
                  <div class="flex items-center gap-2">
                    <button type="button" class="bg-stone-200 dark:bg-stone-800 rounded px-2 text-sm" onclick="this.nextElementSibling.value = Math.max(0, parseInt(this.nextElementSibling.value) - 1)">-</button>
                    <input type="number" class="eo-qty w-12 text-center bg-stone-50 dark:bg-stone-950 border border-stone-300 dark:border-stone-700 rounded text-sm" data-name="${escapeHTML(p.name)}" data-price="${p.price}" value="${qty}" min="0">
                    <button type="button" class="bg-stone-200 dark:bg-stone-800 rounded px-2 text-sm" onclick="this.previousElementSibling.value = parseInt(this.previousElementSibling.value) + 1">+</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
      <div class="flex gap-3 mt-5">
        <button type="button" id="eo-cancel" class="flex-1 bg-stone-100 dark:bg-stone-800 py-2.5 rounded-xl text-sm font-bold">Cancel</button>
        <button type="button" id="eo-save" class="flex-1 bg-amber-700 hover:bg-amber-800 text-white py-2.5 rounded-xl text-sm font-bold">Save Changes</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
  div.querySelector('#eo-cancel').onclick = () => div.remove();
  div.querySelector('#eo-save').onclick = async () => {
    const items = [];
    let total = 0;
    div.querySelectorAll('.eo-qty').forEach((inp) => {
      const qty = parseInt(inp.value, 10) || 0;
      if (qty > 0) {
        const price = parseFloat(inp.dataset.price) || 0;
        const lineTotal = Math.round(price * qty * 100) / 100;
        items.push({ name: inp.dataset.name, price, qty, total: lineTotal });
        total += lineTotal;
      }
    });
    if (items.length === 0) return customAlert('Order must contain at least one item.');
    const choice = await editConfirmPrompt(order.paymentConfirmed);
    if (!choice.proceed) return;

    const updatedData = {
      customer: div.querySelector('#eo-customer').value.trim(),
      contact: div.querySelector('#eo-contact').value.trim(),
      email: div.querySelector('#eo-email').value.trim(),
      fulfilmentMethod: div.querySelector('#eo-fulfilment').value,
      deliveryAddress: div.querySelector('#eo-address').value.trim(),
      preferredDate: div.querySelector('#eo-prefDate').value,
      specialRequests: div.querySelector('#eo-notes').value.trim(),
      items,
      total: Math.round(total * 100) / 100,
      sendEmailType: choice.type
    };
    div.remove();
    await apiCall('ADMIN_EDIT_ORDER', { orderId, updatedData });
    Object.assign(order, updatedData);
    sortAndRenderAdminOrders();
    refreshSummaryPanel();
    showToast('Order updated', 'success');
  };
}

export function renderBakingSummaryHtml(orders, products) {
  const safeOrders = Array.isArray(orders) ? orders : [];
  const totalOrders = safeOrders.length;
  const paidOrders = safeOrders.filter((o) => o.paymentConfirmed);
  const collectedCount = safeOrders.filter((o) => o.status === 'Collected').length;
  const paidRevenue = paidOrders.reduce((s, o) => s + Number(o.total || 0), 0);
  const unpaidRevenue = safeOrders.filter((o) => !o.paymentConfirmed).reduce((s, o) => s + Number(o.total || 0), 0);

  const itemMap = new Map();
  (products || []).forEach((p) => {
    itemMap.set(p.name, { name: p.name, price: Number(p.price || 0), paidQty: 0, unpaidQty: 0, revenue: 0 });
  });
  safeOrders.forEach((o) => {
    (o.items || []).forEach((it) => {
      if (!itemMap.has(it.name)) {
        itemMap.set(it.name, { name: it.name, price: Number(it.price || 0), paidQty: 0, unpaidQty: 0, revenue: 0 });
      }
      const stat = itemMap.get(it.name);
      const q = Number(it.qty || 0);
      if (o.paymentConfirmed) {
        stat.paidQty += q;
        stat.revenue += Number(it.total || (it.price * q));
      } else {
        stat.unpaidQty += q;
      }
    });
  });

  const rows = Array.from(itemMap.values());

  return `
    <div class="space-y-5">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div class="p-4 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
          <p class="text-xs font-bold text-stone-500 uppercase">Total Orders</p>
          <p class="text-2xl font-display font-bold mt-1">${totalOrders}</p>
        </div>
        <div class="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
          <p class="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase">Confirmed Sales</p>
          <p class="text-2xl font-display font-bold text-emerald-800 dark:text-emerald-300 mt-1">$${paidRevenue.toFixed(2)}</p>
        </div>
        <div class="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
          <p class="text-xs font-bold text-amber-800 dark:text-amber-400 uppercase">Pending Payment</p>
          <p class="text-2xl font-display font-bold text-amber-900 dark:text-amber-300 mt-1">$${unpaidRevenue.toFixed(2)}</p>
        </div>
        <div class="p-4 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
          <p class="text-xs font-bold text-stone-500 uppercase">Fulfilled</p>
          <p class="text-2xl font-display font-bold mt-1">${collectedCount} / ${totalOrders}</p>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-display font-bold text-base">Bake Sheet Breakdown</h3>
        <div class="flex gap-2">
          <button type="button" onclick="adminOpenBakeSheetsFolder()" class="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-bold hover:bg-stone-100 dark:hover:bg-stone-800"><i class="fas fa-folder-open text-amber-700 mr-1"></i>Drive Folder</button>
          <button type="button" onclick="adminExportBakeSheet()" class="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold"><i class="fas fa-file-excel mr-1"></i>Export Bake Sheet to Drive</button>
        </div>
      </div>

      <div class="overflow-x-auto border border-stone-200 dark:border-stone-800 rounded-2xl">
        <table class="w-full text-xs sm:text-sm text-left">
          <thead class="bg-stone-100 dark:bg-stone-950 text-[11px] sm:text-xs uppercase text-stone-500">
            <tr>
              <th class="px-2 py-2.5 sm:p-3">Baked Good</th>
              <th class="px-2 py-2.5 sm:p-3 text-right whitespace-nowrap">Price</th>
              <th class="px-2 py-2.5 sm:p-3 text-center whitespace-nowrap">Paid</th>
              <th class="px-2 py-2.5 sm:p-3 text-center whitespace-nowrap">Unpaid</th>
              <th class="px-2 py-2.5 sm:p-3 text-right whitespace-nowrap">Rev</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-200 dark:divide-stone-800">
            ${rows.length === 0 ? '<tr><td colspan="5" class="p-4 text-center text-stone-500">No items yet.</td></tr>' : rows.map((r) => `
              <tr>
                <td class="px-2 py-2.5 sm:p-3 font-semibold">${escapeHTML(r.name)}</td>
                <td class="px-2 py-2.5 sm:p-3 text-right whitespace-nowrap">$${r.price.toFixed(2)}</td>
                <td class="px-2 py-2.5 sm:p-3 text-center font-bold text-emerald-700 dark:text-emerald-400">${r.paidQty}</td>
                <td class="px-2 py-2.5 sm:p-3 text-center text-amber-700 dark:text-amber-400">${r.unpaidQty}</td>
                <td class="px-2 py-2.5 sm:p-3 text-right font-bold whitespace-nowrap">$${r.revenue.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export async function adminExportBakeSheet() {
  const unpaid = State.ordersCache.filter((o) => !o.paymentConfirmed);
  let includeUnpaidIds = [];
  if (unpaid.length > 0) {
    const selected = await exportConfirmPrompt(unpaid);
    if (selected === null) return;
    includeUnpaidIds = selected;
  }

  const eligible = State.ordersCache.filter((o) => o.paymentConfirmed || includeUnpaidIds.includes(o.orderId));
  const statsMap = new Map();
  eligible.forEach((o) => {
    (o.items || []).forEach((it) => {
      if (!statsMap.has(it.name)) statsMap.set(it.name, { name: it.name, price: Number(it.price || 0), qty: 0, revenue: 0 });
      const s = statsMap.get(it.name);
      s.qty += Number(it.qty || 0);
      s.revenue += Number(it.total || (it.price * it.qty));
    });
  });

  const res = await apiCall('ADMIN_EXPORT_BAKE_SHEET', { itemStats: Array.from(statsMap.values()) });
  if (res?.sheetUrl) {
    showToast('Bake Sheet exported to Google Drive!', 'success');
    window.open(res.sheetUrl, '_blank', 'noopener');
  }
}

export async function adminOpenBakeSheetsFolder() {
  const res = await apiCall('ADMIN_GET_BAKE_SHEETS_FOLDER');
  if (res?.folderUrl) window.open(res.folderUrl, '_blank', 'noopener');
}

export function exportOrdersCsv() {
  const headers = ['Order ID', 'Date', 'Customer', 'Phone', 'Email', 'Fulfilment', 'Address', 'Preferred Date', 'Items', 'Total', 'Paid', 'Status', 'Special Requests', 'Remarks'];
  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(csvEscape).join(',')];
  State.ordersCache.forEach((o) => {
    lines.push([
      o.orderId, o.date, o.customer, o.contact, o.email, o.fulfilmentMethod, o.deliveryAddress, o.preferredDate,
      (o.items || []).map((i) => `${i.qty}x ${i.name}`).join('; '),
      Number(o.total || 0).toFixed(2), o.paymentConfirmed ? 'Yes' : 'No', o.status, o.specialRequests, o.remarks
    ].map(csvEscape).join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `HomebodyBakery_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function printBakingChecklist() {
  window.print();
}

export async function applyRemoteOrdersDelta(msg) {
  if (State.currentView !== 'admin_dashboard') return false;
  if (msg.kind === 'patch' && msg.orderId && msg.patch) {
    const order = State.ordersCache.find((o) => o.orderId === msg.orderId);
    if (order) {
      Object.assign(order, msg.patch);
      sortAndRenderAdminOrders();
      refreshSummaryPanel();
      return true;
    }
  }
  const orders = await apiCall('ADMIN_GET_ORDERS', { forceRefresh: true, _silent: true }, true).catch(() => null);
  if (Array.isArray(orders)) {
    State.ordersCache = orders;
    sortAndRenderAdminOrders();
    refreshSummaryPanel();
    return true;
  }
  return false;
}
