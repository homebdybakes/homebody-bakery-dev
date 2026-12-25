import { State } from './state.js';
import { LiveSync } from './live-sync.js';
import { customAlert } from './ui.js';
import {
  renderShop,
  renderMyOrdersPage,
  renderCartPage,
  renderCheckout,
  renderPaymentPage,
  renderSuccess
} from './shop.js';
import {
  renderAdminLogin,
  renderAdminDashboard
} from './admin-dashboard.js';

export async function renderView(view, params = {}) {
  const container = document.getElementById('app-container');
  const headerContainer = document.getElementById('header-container');

  const isAdminView = view === 'admin_dashboard';
  document.getElementById('backBtn')?.classList.toggle('hidden', view === 'shop');
  document.getElementById('headerCartIcon')?.classList.toggle('hidden', isAdminView || view === 'admin_login');
  document.getElementById('headerMyOrdersBtn')?.classList.toggle('hidden', isAdminView || view === 'admin_login');
  document.getElementById('adminRefreshBtn')?.classList.toggle('hidden', !isAdminView);
  document.getElementById('adminLogoutBtn')?.classList.toggle('hidden', !isAdminView);
  document.getElementById('settingsGearIcon')?.classList.toggle('hidden', isAdminView);

  if (isAdminView) {
    container.classList.remove('max-w-6xl');
    container.classList.add('w-full', 'max-w-[1500px]');
    headerContainer.classList.remove('max-w-6xl');
    headerContainer.classList.add('w-full', 'max-w-[1500px]');
  } else {
    container.classList.remove('max-w-[1500px]');
    container.classList.add('w-full', 'max-w-6xl');
    headerContainer.classList.remove('max-w-[1500px]');
    headerContainer.classList.add('w-full', 'max-w-6xl');
  }

  LiveSync.setView(view);
  container.innerHTML = '';
  window.scrollTo(0, 0);

  try {
    if (view === 'shop') await renderShop(container);
    else if (view === 'my_orders') await renderMyOrdersPage(container);
    else if (view === 'cart') await renderCartPage(container);
    else if (view === 'checkout') await renderCheckout(container);
    else if (view === 'payment') await renderPaymentPage(container, params);
    else if (view === 'success') await renderSuccess(container, params);
    else if (view === 'admin_login') renderAdminLogin(container);
    else if (view === 'admin_dashboard') await renderAdminDashboard(container);
  } catch (err) {
    // Auth expiry & API errors are already surfaced via styled modal / redirect
    if (!err?.message || !/Invalid or expired Admin session/i.test(err.message)) {
      console.error('View render error:', err);
    }
  }
}

function buildHash(view, params = {}) {
  if (view === 'my_orders') return '#/my-orders';
  if (view === 'cart') return '#/cart';
  if (view === 'checkout') return '#/checkout';
  if (view === 'payment') return `#/payment?${new URLSearchParams(params).toString()}`;
  if (view === 'success') return `#/success?${new URLSearchParams(params).toString()}`;
  if (view === 'admin_login') return '#/admin/login';
  if (view === 'admin_dashboard') return '#/admin/dashboard';
  return '#/';
}

export const Router = {
  navigate: async (view, params = {}) => {
    if (view === 'admin_login' && State.adminToken) {
      view = 'admin_dashboard';
    }
    const targetHash = buildHash(view, params);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
      return;
    }
    return await Router.init();
  },
  goBack: () => {
    if (window.history.length > 1) window.history.back();
    else Router.navigate('shop');
  },
  init: async () => {
    const rawHash = window.location.hash || '#/';
    const stripped = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
    const [routePath, queryStr] = stripped.split('?');
    const params = queryStr ? Object.fromEntries(new URLSearchParams(queryStr).entries()) : {};

    let view = 'shop';
    if (routePath === '/my-orders') view = 'my_orders';
    else if (routePath === '/cart') view = 'cart';
    else if (routePath === '/checkout') view = 'checkout';
    else if (routePath === '/payment') view = 'payment';
    else if (routePath === '/success') view = 'success';
    else if (routePath === '/admin/login') view = State.adminToken ? 'admin_dashboard' : 'admin_login';
    else if (routePath === '/admin/dashboard') view = State.adminToken ? 'admin_dashboard' : 'admin_login';

    return await renderView(view, params);
  }
};

export function adminLogout() {
  localStorage.removeItem('ahb_adminSessionToken');
  State.adminToken = null;
  State.emailQuota = null;
  LiveSync.refreshAuth();
  Router.navigate('shop');
}

export async function refreshAdminDashboard() {
  const btn = document.getElementById('adminRefreshBtn');
  const icon = btn?.querySelector('i');
  if (icon) icon.classList.add('fa-spin');
  if (btn) { btn.disabled = true; btn.classList.add('opacity-50'); }

  try {
    await renderAdminDashboard(document.getElementById('app-container'), { forceRefresh: true, initialTab: State.activeAdminTab });
  } catch (e) {
    customAlert('Failed to refresh: ' + (e.message || e));
  } finally {
    if (icon) icon.classList.remove('fa-spin');
    if (btn) { btn.disabled = false; btn.classList.remove('opacity-50'); }
  }
}
