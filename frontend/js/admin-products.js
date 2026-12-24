import { State, saveState, escapeHTML, compressImage, driveImageUrl } from './state.js';
import { apiCall } from './api.js';
import { loadSortable } from './lib-loader.js';
import { customAlert, customConfirm, showToast } from './ui.js';

let activeSortableInstance = null;

const DEFAULT_CATEGORIES = ['Cakes', 'Cookies', 'Pastries', 'Tarts', 'Breads', 'Gift Boxes', 'Seasonal', 'Signature Bakes'];

export function renderAdminProductsList(products) {
  if (!products || products.length === 0) {
    return '<p class="text-sm text-stone-500 dark:text-stone-400 col-span-full py-4 text-center">No baked goods added yet. Use the form above to add your first item!</p>';
  }
  return products.map((p) => {
    const soldOut = p.isAvailable === false;
    return `
      <div class="flex items-center gap-3 border border-stone-200 dark:border-stone-800 p-3 rounded-xl bg-white dark:bg-stone-950 product-item ${soldOut ? 'opacity-65' : ''}" data-id="${escapeHTML(p.id)}">
        <div class="drag-handle cursor-grab active:cursor-grabbing text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 px-1 py-2">
          <i class="fas fa-grip-vertical"></i>
        </div>
        ${p.imageId
          ? `<img src="${driveImageUrl(p.imageId)}" loading="lazy" class="w-12 h-12 object-cover rounded-lg shrink-0">`
          : '<div class="w-12 h-12 rounded-lg bg-amber-50 dark:bg-stone-800 flex items-center justify-center text-amber-700/60 text-sm shrink-0"><i class="fas fa-cake-candles"></i></div>'
        }
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <p class="font-bold text-sm text-stone-900 dark:text-stone-100 break-words">${escapeHTML(p.name)}</p>
            ${p.category ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">${escapeHTML(p.category)}</span>` : ''}
            ${soldOut ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300">SOLD OUT</span>' : ''}
            ${p.stockLimit ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300">Batch ${p.stockLimit}</span>` : ''}
          </div>
          ${p.description ? `<p class="text-xs text-stone-600 dark:text-stone-400 mt-0.5 break-words line-clamp-2">${escapeHTML(p.description)}</p>` : ''}
          <p class="text-xs font-bold text-amber-800 dark:text-amber-400 mt-0.5">$${Number(p.price).toFixed(2)}</p>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-pid="${escapeHTML(p.id)}" onclick="adminEditProductModal(this.dataset.pid)" class="text-amber-700 hover:text-amber-900 dark:text-amber-400 p-2" title="Edit Bake"><i class="fas fa-edit"></i></button>
          <button type="button" data-pid="${escapeHTML(p.id)}" onclick="adminDeleteProduct(this.dataset.pid)" class="text-red-500 hover:text-red-700 dark:text-red-400 p-2" title="Delete Bake"><i class="fas fa-trash"></i></button>
        </div>
      </div>
    `;
  }).join('');
}

export async function initProductsSortable() {
  const listEl = document.getElementById('adminProductsList');
  if (!listEl) return;
  if (activeSortableInstance) {
    try { activeSortableInstance.destroy(); } catch {}
    activeSortableInstance = null;
  }
  const Sortable = await loadSortable().catch(() => null);
  if (!Sortable) return;
  activeSortableInstance = new Sortable(listEl, {
    handle: '.drag-handle',
    animation: 150,
    onEnd: async (evt) => {
      if (evt.oldIndex === evt.newIndex) return;
      const moved = State.products.splice(evt.oldIndex, 1)[0];
      State.products.splice(evt.newIndex, 0, moved);
      saveState();
      await apiCall('ADMIN_REORDER_PRODUCTS', { productIds: State.products.map((p) => p.id) }, true);
      showToast('Menu order saved', 'success');
    }
  });
}

export function renderProductsPanelHtml(shop, products) {
  return `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="bg-stone-50 dark:bg-stone-950 p-4 rounded-2xl border border-stone-200 dark:border-stone-800">
        <h4 class="font-display font-bold text-sm mb-3">Menu Poster Image / PDF (Optional)</h4>
        ${shop?.summaryImageId ? `
          <div class="mb-3 p-2 bg-white dark:bg-stone-900 rounded-lg border border-stone-200 dark:border-stone-700 flex justify-between items-center gap-2">
            <span class="text-xs text-emerald-700 dark:text-emerald-400 font-bold truncate"><i class="fas fa-check-circle mr-1"></i>${escapeHTML(shop.summaryImageName || 'Menu Poster')}</span>
            <button type="button" onclick="adminRemoveSummaryFile('image')" class="text-red-500 hover:text-red-700 text-xs font-bold shrink-0"><i class="fas fa-trash"></i> Remove</button>
          </div>` : ''}
        <div class="mb-2.5 relative">
          <label id="summaryImageLabel" for="summaryImage" class="block w-full text-center p-2.5 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl cursor-pointer text-xs bg-white dark:bg-stone-900">Choose Menu Poster Image</label>
          <input type="file" id="summaryImage" accept="image/*" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onchange="document.getElementById('summaryImageLabel').textContent = this.files[0] ? this.files[0].name : 'Choose Menu Poster Image'">
        </div>
        <button type="button" onclick="adminUploadSummaryFile('image')" class="w-full bg-stone-900 hover:bg-black text-white dark:bg-white dark:text-stone-950 py-2 rounded-xl font-bold text-xs mb-4 transition-colors">Upload Menu Image</button>

        ${shop?.summaryPdfId ? `
          <div class="mb-3 p-2 bg-white dark:bg-stone-900 rounded-lg border border-stone-200 dark:border-stone-700 flex justify-between items-center gap-2">
            <span class="text-xs text-emerald-700 dark:text-emerald-400 font-bold truncate"><i class="fas fa-check-circle mr-1"></i>${escapeHTML(shop.summaryPdfName || 'Menu PDF')}</span>
            <button type="button" onclick="adminRemoveSummaryFile('pdf')" class="text-red-500 hover:text-red-700 text-xs font-bold shrink-0"><i class="fas fa-trash"></i> Remove</button>
          </div>` : ''}
        <div class="mb-2.5 relative">
          <label id="summaryPdfLabel" for="summaryPdf" class="block w-full text-center p-2.5 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl cursor-pointer text-xs bg-white dark:bg-stone-900">Choose Menu PDF</label>
          <input type="file" id="summaryPdf" accept="application/pdf" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onchange="document.getElementById('summaryPdfLabel').textContent = this.files[0] ? this.files[0].name : 'Choose Menu PDF'">
        </div>
        <button type="button" onclick="adminUploadSummaryFile('pdf')" class="w-full bg-stone-900 hover:bg-black text-white dark:bg-white dark:text-stone-950 py-2 rounded-xl font-bold text-xs transition-colors">Upload Menu PDF</button>
      </div>

      <div class="bg-stone-50 dark:bg-stone-950 p-4 rounded-2xl border border-stone-200 dark:border-stone-800">
        <h4 class="font-display font-bold text-sm mb-3">Add Baked Good</h4>
        <div class="grid grid-cols-2 gap-2 mb-2">
          <input type="text" id="pName" placeholder="Bake Name *" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-white dark:bg-stone-900">
          <input type="number" id="pPrice" step="0.01" min="0" placeholder="Price ($) *" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-white dark:bg-stone-900">
        </div>
        <div class="grid grid-cols-2 gap-2 mb-2">
          <input type="text" id="pCategory" list="bakeryCategoriesList" placeholder="Category (e.g. Cakes)" value="Signature Bakes" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-white dark:bg-stone-900">
          <datalist id="bakeryCategoriesList">
            ${DEFAULT_CATEGORIES.map((c) => `<option value="${escapeHTML(c)}"></option>`).join('')}
          </datalist>
          <input type="number" id="pStockLimit" min="1" placeholder="Batch Limit (optional)" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-white dark:bg-stone-900">
        </div>
        <textarea id="pDesc" placeholder="Description, flavours &amp; allergens..." rows="2" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl mb-2 text-sm bg-white dark:bg-stone-900"></textarea>
        <div class="mb-3 relative">
          <label for="pImg" class="block w-full text-center p-2 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl cursor-pointer text-xs bg-white dark:bg-stone-900">Choose Bake Photo (Optional)</label>
          <input type="file" id="pImg" accept="image/*" class="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onchange="this.previousElementSibling.textContent = this.files[0] ? this.files[0].name : 'Choose Bake Photo (Optional)'">
        </div>
        <button type="button" id="addBakeBtn" onclick="adminAddProduct()" class="w-full bg-amber-700 hover:bg-amber-800 text-white py-2.5 rounded-xl font-bold text-sm transition-colors">Add to Menu</button>
      </div>
    </div>

    <div id="adminProductsList" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-5">
      ${renderAdminProductsList(products)}
    </div>
  `;
}

export async function adminUploadSummaryFile(type) {
  const fileInput = document.getElementById(type === 'image' ? 'summaryImage' : 'summaryPdf');
  if (!fileInput || !fileInput.files?.length) return customAlert('Please select a file first.');
  const file = fileInput.files[0];

  let base64;
  let mimeType = file.type;
  try {
    if (type === 'pdf') {
      base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Failed to read PDF.'));
        reader.onload = (e) => resolve(e.target.result);
        reader.readAsDataURL(file);
      });
    } else {
      const compressed = await compressImage(file, 2000);
      base64 = compressed.base64;
      mimeType = compressed.mimeType;
    }
  } catch (err) {
    return customAlert(err.message);
  }

  const payload = type === 'image'
    ? { summaryImageBase64: base64, summaryImageMimeType: mimeType, summaryImageName: file.name }
    : { summaryPdfBase64: base64, summaryPdfMimeType: mimeType, summaryPdfName: file.name };

  const res = await apiCall('ADMIN_SAVE_SHOP', { payload });
  if (res?.shop) State.shop = res.shop;
  saveState();
  showToast('Menu file uploaded!', 'success');
  window.renderAdminDashboardView('products');
}

export async function adminRemoveSummaryFile(type) {
  if (!await customConfirm('Remove this menu file?')) return;
  const payload = type === 'image' ? { removeSummaryImage: true } : { removeSummaryPdf: true };
  const res = await apiCall('ADMIN_SAVE_SHOP', { payload });
  if (res?.shop) State.shop = res.shop;
  saveState();
  showToast('Menu file removed', 'info');
  window.renderAdminDashboardView('products');
}

export async function adminAddProduct() {
  const name = document.getElementById('pName').value.trim();
  const price = parseFloat(document.getElementById('pPrice').value);
  const category = document.getElementById('pCategory').value.trim() || 'Signature Bakes';
  const stockRaw = document.getElementById('pStockLimit')?.value;
  const stockLimit = stockRaw ? parseInt(stockRaw, 10) : null;

  if (!name) return customAlert('Please enter the bake name.');
  if (!isFinite(price) || price < 0) return customAlert('Please enter a valid price.');

  const fileInput = document.getElementById('pImg');
  let imageBase64 = null;
  let mimeType = null;
  if (fileInput?.files?.length) {
    try {
      const compressed = await compressImage(fileInput.files[0], 700, true);
      imageBase64 = compressed.base64;
      mimeType = compressed.mimeType;
    } catch (err) {
      return customAlert(err.message);
    }
  }

  const updated = await apiCall('ADMIN_SAVE_PRODUCT', {
    product: {
      name,
      category,
      price,
      description: document.getElementById('pDesc').value.trim(),
      isAvailable: true,
      stockLimit: stockLimit && stockLimit > 0 ? stockLimit : null,
      imageBase64,
      mimeType
    }
  });

  State.products = updated;
  saveState();

  document.getElementById('pName').value = '';
  document.getElementById('pPrice').value = '';
  document.getElementById('pDesc').value = '';
  if (document.getElementById('pStockLimit')) document.getElementById('pStockLimit').value = '';
  if (fileInput) {
    fileInput.value = '';
    if (fileInput.previousElementSibling) fileInput.previousElementSibling.textContent = 'Choose Bake Photo (Optional)';
  }

  const tabBtn = document.getElementById('tab-products');
  if (tabBtn) tabBtn.textContent = `Menu & Bakes (${State.products.length})`;
  document.getElementById('adminProductsList').innerHTML = renderAdminProductsList(State.products);
  await initProductsSortable();
  showToast(`Added "${name}" to menu`, 'success');
}

export function adminEditProductModal(productId) {
  const product = State.products.find((p) => p.id === productId);
  if (!product) return;
  document.getElementById('editProductModal')?.remove();

  const div = document.createElement('div');
  div.id = 'editProductModal';
  div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
  div.innerHTML = `
    <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-md w-full border border-stone-200 dark:border-stone-800 max-h-[90vh] overflow-y-auto">
      <h3 class="text-lg font-display font-bold mb-4">Edit Baked Good</h3>
      <form id="editProductForm" class="space-y-3">
        <div>
          <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Bake Name *</label>
          <input type="text" id="ep-name" required value="${escapeHTML(product.name)}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Price ($) *</label>
            <input type="number" id="ep-price" step="0.01" min="0" required value="${Number(product.price)}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950">
          </div>
          <div>
            <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Category</label>
            <input type="text" id="ep-cat" list="bakeryCategoriesList" value="${escapeHTML(product.category || 'Signature Bakes')}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950">
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Batch Limit (Optional)</label>
          <input type="number" id="ep-stock" min="1" placeholder="Unlimited" value="${product.stockLimit || ''}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950">
        </div>
        <div>
          <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Description / Allergens</label>
          <textarea id="ep-desc" rows="3" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950">${escapeHTML(product.description || '')}</textarea>
        </div>
        <label class="flex items-center gap-2.5 p-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 cursor-pointer">
          <input type="checkbox" id="ep-available" class="w-4 h-4 accent-emerald-600" ${product.isAvailable !== false ? 'checked' : ''}>
          <span class="text-sm font-semibold">Available for purchase (uncheck for Sold Out)</span>
        </label>
        <div>
          <label class="block text-xs font-bold uppercase text-stone-500 mb-1">Replace Photo (Optional)</label>
          <input type="file" id="ep-img" accept="image/*" class="w-full text-xs">
        </div>
        <div class="flex gap-3 pt-2">
          <button type="button" id="ep-cancel" class="flex-1 bg-stone-100 dark:bg-stone-800 py-2.5 rounded-xl text-sm font-bold">Cancel</button>
          <button type="submit" class="flex-1 bg-amber-700 hover:bg-amber-800 text-white py-2.5 rounded-xl text-sm font-bold">Save Bake</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(div);
  div.querySelector('#ep-cancel').onclick = () => div.remove();

  div.querySelector('#editProductForm').onsubmit = async (e) => {
    e.preventDefault();
    const name = div.querySelector('#ep-name').value.trim();
    const price = parseFloat(div.querySelector('#ep-price').value);
    const category = div.querySelector('#ep-cat').value.trim() || 'Signature Bakes';
    const stockVal = div.querySelector('#ep-stock').value;
    const stockLimit = stockVal ? parseInt(stockVal, 10) : null;
    const description = div.querySelector('#ep-desc').value.trim();
    const isAvailable = div.querySelector('#ep-available').checked;
    const fileInput = div.querySelector('#ep-img');

    let imageBase64 = null;
    let mimeType = null;
    if (fileInput?.files?.length) {
      try {
        const compressed = await compressImage(fileInput.files[0], 700, true);
        imageBase64 = compressed.base64;
        mimeType = compressed.mimeType;
      } catch (err) {
        return customAlert(err.message);
      }
    }

    div.remove();
    const updated = await apiCall('ADMIN_SAVE_PRODUCT', {
      product: {
        id: productId,
        name,
        category,
        price,
        description,
        isAvailable,
        stockLimit: stockLimit && stockLimit > 0 ? stockLimit : null,
        ...(imageBase64 ? { imageBase64, mimeType } : {})
      }
    });

    State.products = updated;
    saveState();
    const listEl = document.getElementById('adminProductsList');
    if (listEl) {
      listEl.innerHTML = renderAdminProductsList(State.products);
      await initProductsSortable();
    }
    showToast(`Updated "${name}"`, 'success');
  };
}

export async function adminDeleteProduct(productId) {
  if (!await customConfirm('Remove this item from the bakery menu?')) return;
  const updated = await apiCall('ADMIN_DELETE_PRODUCT', { productId });
  State.products = updated;
  saveState();
  const tabBtn = document.getElementById('tab-products');
  if (tabBtn) tabBtn.textContent = `Menu & Bakes (${State.products.length})`;
  document.getElementById('adminProductsList').innerHTML = renderAdminProductsList(State.products);
  await initProductsSortable();
  showToast('Item deleted from menu', 'info');
}
