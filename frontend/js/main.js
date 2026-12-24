import { State, initTheme, toggleDarkMode, updateCartCount, getCartTotal } from './state.js';
import { getAppEnv } from './api.js';
import { LiveSync } from './live-sync.js';
import { VersionSync } from './version-check.js';
import { downloadQRCode } from './paynow.js';
import { Router, adminLogout, refreshAdminDashboard } from './router.js';
import {
  renderShop,
  updateQty,
  handleCartCheckout,
  handleFulfilmentChange,
  handleOrderSubmit,
  handlePaymentSubmit,
  verifyPendingOrders
} from './shop.js';
import {
  togglePassword,
  handleAdminLogin,
  renderAdminDashboard,
  switchAdminTab,
  toggleShopOpenStatus,
  saveShopSettings,
  addCustomSocialRow,
  updateSocialPreview,
  adminSendTestEmailPrompt
} from './admin-dashboard.js';
import {
  renderAdminProductsList,
  initProductsSortable,
  adminUploadSummaryFile,
  adminRemoveSummaryFile,
  adminAddProduct,
  adminEditProductModal,
  adminDeleteProduct
} from './admin-products.js';
import {
  filterAdminOrders,
  debouncedFilterAdminOrders,
  sortAndRenderAdminOrders,
  toggleOrdersFilterDrawer,
  resetOrdersFilters,
  startEditRemark,
  cancelEditRemark,
  saveRemark,
  deleteRemark,
  updateOrdPaymentStatus,
  updateOrdCollectedStatus,
  adminOrderDocsModal,
  adminDeleteOrder,
  adminResendEmail,
  adminEditOrderModal,
  adminExportBakeSheet,
  adminOpenBakeSheetsFolder,
  exportOrdersCsv,
  printBakingChecklist,
  applyRemoteOrdersDelta
} from './admin-orders.js';

initTheme();

function renderAdminDashboardView(tab) {
  return renderAdminDashboard(document.getElementById('app-container'), { forceRefresh: false, initialTab: tab });
}

Object.assign(window, {
  State,
  Router,
  LiveSync,
  toggleDarkMode,
  adminLogout,
  refreshAdminDashboard,
  renderAdminDashboardView,
  downloadQRCode,
  updateQty,
  handleCartCheckout,
  handleFulfilmentChange,
  handleOrderSubmit,
  handlePaymentSubmit,
  togglePassword,
  handleAdminLogin,
  switchAdminTab,
  toggleShopOpenStatus,
  saveShopSettings,
  addCustomSocialRow,
  updateSocialPreview,
  adminSendTestEmailPrompt,
  adminUploadSummaryFile,
  adminRemoveSummaryFile,
  adminAddProduct,
  adminEditProductModal,
  adminDeleteProduct,
  filterAdminOrders,
  debouncedFilterAdminOrders,
  sortAndRenderAdminOrders,
  toggleOrdersFilterDrawer,
  resetOrdersFilters,
  startEditRemark,
  cancelEditRemark,
  saveRemark,
  deleteRemark,
  updateOrdPaymentStatus,
  updateOrdCollectedStatus,
  adminOrderDocsModal,
  adminDeleteOrder,
  adminResendEmail,
  adminEditOrderModal,
  adminExportBakeSheet,
  adminOpenBakeSheetsFolder,
  exportOrdersCsv,
  printBakingChecklist
});

LiveSync.subscribe((msg) => {
  if (msg.type === 'delta:orders') {
    applyRemoteOrdersDelta(msg);
  } else if (msg.type === 'delta:shop') {
    if (State.currentView === 'shop') renderShop(document.getElementById('app-container'));
  } else if (msg.type === 'delta:products') {
    if (State.currentView === 'shop') {
      renderShop(document.getElementById('app-container'));
    } else if (State.currentView === 'admin_dashboard') {
      const listEl = document.getElementById('adminProductsList');
      if (listEl) {
        listEl.innerHTML = renderAdminProductsList(State.products);
        initProductsSortable();
      }
    }
  }
});

window.addEventListener('hashchange', () => Router.init());

window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    try { State.cart = JSON.parse(localStorage.getItem('ahb_cart')) || []; } catch { State.cart = []; }
    updateCartCount();
    const totalEl = document.getElementById('bottomTotal');
    if (totalEl) totalEl.innerText = `$${getCartTotal()}`;
  }
});

// Boot application
if (typeof window.__ahbMarkBooted === 'function') window.__ahbMarkBooted();
LiveSync.init();
VersionSync.init();
getAppEnv();
Router.init();
verifyPendingOrders();
