import { escapeHTML } from './state.js';

export function showLoading(show, text = 'Processing...') {
  const el = document.getElementById('loadingOverlay');
  const txt = document.getElementById('loadingText');
  if (txt) txt.innerText = text;
  if (!el) return;
  if (show) el.classList.remove('hidden');
  else el.classList.add('hidden');
}

export function showToast(message, tone = 'info') {
  let host = document.getElementById('toastContainer');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastContainer';
    host.className = 'fixed top-16 right-4 z-[110] flex flex-col gap-2 max-w-xs w-full pointer-events-none';
    document.body.appendChild(host);
  }
  const palette = {
    success: 'bg-emerald-600 text-white border-emerald-500',
    error: 'bg-red-600 text-white border-red-500',
    warning: 'bg-amber-600 text-white border-amber-500',
    info: 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900 border-stone-700'
  }[tone] || 'bg-stone-900 text-white border-stone-700';

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto px-3.5 py-2.5 rounded-xl shadow-lg border text-xs font-bold fade-in ${palette}`;
  toast.textContent = String(message || '');
  host.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 2800);
}

export function customAlert(msg) {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-sm w-full border border-stone-200 dark:border-stone-800">
        <h3 class="text-lg font-display font-bold mb-3">Notice</h3>
        <p class="text-sm text-stone-700 dark:text-stone-300 mb-6 break-words whitespace-pre-line"></p>
        <div class="flex justify-end">
          <button type="button" class="bg-amber-700 hover:bg-amber-800 text-white px-4 py-2.5 rounded-xl text-sm font-bold w-full transition-colors" id="ca-ok">OK</button>
        </div>
      </div>
    `;
    div.querySelector('p').textContent = String(msg ?? '');
    document.body.appendChild(div);
    div.querySelector('#ca-ok').onclick = () => { div.remove(); resolve(); };
  });
}

export function customConfirm(msg, { title = 'Confirm Action', confirmText = 'Confirm', cancelText = 'Cancel', confirmTone = 'danger' } = {}) {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[105] flex items-center justify-center bg-black/60 p-4';
    const confirmCls = confirmTone === 'primary'
      ? 'bg-amber-700 hover:bg-amber-800 text-white'
      : 'bg-red-600 hover:bg-red-700 text-white';
    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-sm w-full border border-stone-200 dark:border-stone-800">
        <h3 class="text-lg font-display font-bold mb-3">${escapeHTML(title)}</h3>
        <p class="text-sm text-stone-700 dark:text-stone-300 mb-6 break-words whitespace-pre-line"></p>
        <div class="flex justify-end gap-3">
          <button type="button" class="flex-1 bg-stone-100 hover:bg-stone-200 text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-300 px-4 py-2 rounded-xl text-sm font-bold transition-colors" id="cc-cancel">${escapeHTML(cancelText)}</button>
          <button type="button" class="flex-1 ${confirmCls} px-4 py-2 rounded-xl text-sm font-bold transition-colors" id="cc-ok">${escapeHTML(confirmText)}</button>
        </div>
      </div>
    `;
    div.querySelector('p').textContent = String(msg ?? '');
    document.body.appendChild(div);
    const cleanup = (val) => {
      document.removeEventListener('keydown', onKey);
      div.remove();
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(false); };
    document.addEventListener('keydown', onKey);
    div.querySelector('#cc-cancel').onclick = () => cleanup(false);
    div.querySelector('#cc-ok').onclick = () => cleanup(true);
  });
}

export function customPrompt({
  title = 'Enter Value',
  message = '',
  placeholder = '',
  defaultValue = '',
  inputType = 'text',
  confirmText = 'Continue',
  cancelText = 'Cancel'
} = {}) {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[105] flex items-center justify-center bg-black/60 p-4';
    div.innerHTML = `
      <form class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-sm w-full border border-stone-200 dark:border-stone-800">
        <h3 class="text-lg font-display font-bold mb-2">${escapeHTML(title)}</h3>
        ${message ? `<p class="text-xs text-stone-600 dark:text-stone-400 mb-4 break-words">${escapeHTML(message)}</p>` : '<div class="mb-3"></div>'}
        <input type="${escapeHTML(inputType)}" id="cp-input" placeholder="${escapeHTML(placeholder)}" class="w-full p-2.5 border border-stone-300 dark:border-stone-700 rounded-xl text-sm bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-600 mb-5" required>
        <div class="flex justify-end gap-3">
          <button type="button" class="flex-1 bg-stone-100 hover:bg-stone-200 text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-300 px-4 py-2 rounded-xl text-sm font-bold transition-colors" id="cp-cancel">${escapeHTML(cancelText)}</button>
          <button type="submit" class="flex-1 bg-amber-700 hover:bg-amber-800 text-white px-4 py-2 rounded-xl text-sm font-bold transition-colors" id="cp-ok">${escapeHTML(confirmText)}</button>
        </div>
      </form>
    `;
    document.body.appendChild(div);
    const input = div.querySelector('#cp-input');
    input.value = String(defaultValue || '');
    const cleanup = (val) => {
      document.removeEventListener('keydown', onKey);
      div.remove();
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(null); };
    document.addEventListener('keydown', onKey);
    div.querySelector('#cp-cancel').onclick = () => cleanup(null);
    div.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      cleanup(v);
    };
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

export function paymentConfirmPrompt() {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-sm w-full border border-stone-200 dark:border-stone-800">
        <h3 class="text-lg font-display font-bold mb-3">Confirm Payment</h3>
        <p class="text-sm text-stone-700 dark:text-stone-300 mb-6">Send a "Payment Confirmed" email to this customer?</p>
        <div class="flex flex-col gap-2">
          <button type="button" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="pc-send">Yes, Confirm &amp; Send Email</button>
          <button type="button" class="w-full bg-amber-700 hover:bg-amber-800 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="pc-no-send">Yes, Confirm (No Email)</button>
          <button type="button" class="w-full bg-stone-200 hover:bg-stone-300 text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-300 px-4 py-2.5 rounded-xl text-sm font-bold mt-2 transition-colors" id="pc-cancel">Cancel</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    div.querySelector('#pc-send').onclick = () => { div.remove(); resolve({ confirm: true, sendEmail: true }); };
    div.querySelector('#pc-no-send').onclick = () => { div.remove(); resolve({ confirm: true, sendEmail: false }); };
    div.querySelector('#pc-cancel').onclick = () => { div.remove(); resolve({ confirm: false }); };
  });
}

export function editConfirmPrompt(isPaid) {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-sm w-full border border-stone-200 dark:border-stone-800">
        <h3 class="text-lg font-display font-bold mb-3">Save Order Changes</h3>
        <p class="text-sm text-stone-700 dark:text-stone-300 mb-6">How would you like to notify the customer?</p>
        <div class="flex flex-col gap-2">
          ${isPaid ? '<button type="button" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="ec-send-confirmed">Send "Payment Confirmed" Email</button>' : ''}
          <button type="button" class="w-full bg-amber-700 hover:bg-amber-800 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="ec-send-update">Send "Order Updated" Email</button>
          <button type="button" class="w-full bg-stone-600 hover:bg-stone-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="ec-no-send">Do not send email</button>
          <button type="button" class="w-full bg-stone-200 hover:bg-stone-300 text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-300 px-4 py-2.5 rounded-xl text-sm font-bold mt-2 transition-colors" id="ec-cancel">Cancel</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    if (isPaid) {
      div.querySelector('#ec-send-confirmed').onclick = () => { div.remove(); resolve({ proceed: true, type: 'CONFIRMED' }); };
    }
    div.querySelector('#ec-send-update').onclick = () => { div.remove(); resolve({ proceed: true, type: 'UPDATE' }); };
    div.querySelector('#ec-no-send').onclick = () => { div.remove(); resolve({ proceed: true, type: 'NONE' }); };
    div.querySelector('#ec-cancel').onclick = () => { div.remove(); resolve({ proceed: false }); };
  });
}

export function exportConfirmPrompt(unpaidOrders) {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    div.className = 'fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4';
    div.innerHTML = `
      <div class="bg-white dark:bg-stone-900 text-stone-900 dark:text-white p-6 rounded-2xl shadow-2xl max-w-2xl w-full border border-stone-200 dark:border-stone-800 max-h-[90vh] flex flex-col">
        <h3 class="text-lg font-display font-bold mb-2 text-amber-600"><i class="fas fa-exclamation-triangle mr-1"></i> Unpaid Orders Detected</h3>
        <p class="text-sm text-stone-700 dark:text-stone-300 mb-4">Select any unpaid orders you want to <strong>INCLUDE</strong> in the Bake Sheet export.</p>
        <div class="flex-1 overflow-y-auto mb-4 border border-stone-300 dark:border-stone-700 rounded-xl bg-stone-50 dark:bg-stone-800 p-2 space-y-2">
          ${unpaidOrders.map((o) => `
            <label class="flex items-start gap-3 p-2 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-lg cursor-pointer transition-colors">
              <input type="checkbox" class="export-include-cb w-5 h-5 rounded text-amber-700 accent-amber-700 shrink-0 mt-0.5" value="${escapeHTML(o.orderId)}">
              <div class="flex-1 min-w-0">
                <p class="font-bold text-sm break-words">${escapeHTML(o.customer)} (${escapeHTML(o.orderId)})</p>
                <p class="text-xs text-stone-500 dark:text-stone-400 break-words">$${o.total.toFixed(2)} - ${o.items.map((i) => `${i.qty}x ${escapeHTML(i.name)}`).join(', ')}</p>
              </div>
            </label>
          `).join('')}
        </div>
        <div class="flex gap-2 shrink-0">
          <button type="button" class="flex-1 bg-stone-200 hover:bg-stone-300 text-stone-800 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-300 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="ex-cancel">Cancel</button>
          <button type="button" class="flex-1 bg-amber-700 hover:bg-amber-800 text-white px-4 py-2.5 rounded-xl text-sm font-bold transition-colors" id="ex-proceed">Export Bake Sheet</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
    div.querySelector('#ex-cancel').onclick = () => { div.remove(); resolve(null); };
    div.querySelector('#ex-proceed').onclick = () => {
      const included = Array.from(div.querySelectorAll('.export-include-cb:checked')).map((cb) => cb.value);
      div.remove();
      resolve(included);
    };
  });
}
