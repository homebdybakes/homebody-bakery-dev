// Alicia Ho Bakery - Single-Shop Google Apps Script Backend (Pure GAS V8)
// ROOT_FOLDER_ID, GAS_URL, APP_ENV, CONFIG are defined in config.js

var _activeRootFolderId = null;
var CACHE_TTL_SECONDS = 300; // 5 minutes
var ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    success: true,
    service: "Alicia Ho Bakery API",
    env: typeof APP_ENV !== "undefined" ? APP_ENV : "Unknown"
  })).setMimeType(ContentService.MimeType.JSON);
}

// Run this once manually inside the Apps Script Editor to grant Drive, Sheets & MailApp scopes
// and auto-create Shop_Settings, Shop_Orders, and Products/ inside the active Drive folder.
function authorizeAndInitialize() {
  var shop = getShopSettings(true);
  var products = getProducts(true);
  var ordersSheetId = getOrdersSheetId();
  var diag = _getEmailDiagnostics();
  console.log("Initialized Alicia Ho Bakery (" + (typeof APP_ENV !== "undefined" ? APP_ENV : "") + ")");
  console.log("Root Folder ID: " + _getActiveRootId());
  console.log("Shop Name: " + shop.shopName);
  console.log("Orders Sheet ID: " + ordersSheetId);
  console.log("Products count: " + products.length);
  console.log("Email Quota Remaining: " + diag.remainingDailyQuota);
  return {
    rootFolderId: _getActiveRootId(),
    shopName: shop.shopName,
    ordersSheetId: ordersSheetId,
    productsCount: products.length,
    emailDiagnostics: diag
  };
}

function forceEmailAuthorization() {
  var quota = MailApp.getRemainingDailyQuota();
  console.log("Email Quota Remaining: " + quota);
  return quota;
}

// =========================================================
// CACHE & LOCK HELPERS
// =========================================================
function _getActiveRootId() {
  if (_activeRootFolderId) return _activeRootFolderId;
  if (typeof ROOT_FOLDER_ID !== "undefined" && ROOT_FOLDER_ID) return ROOT_FOLDER_ID;
  if (typeof CONFIG !== "undefined" && typeof APP_ENV !== "undefined" && CONFIG[APP_ENV]) {
    return CONFIG[APP_ENV].ROOT_FOLDER_ID;
  }
  throw new Error("ROOT_FOLDER_ID is not configured in backend/config.js.");
}

function _cacheKeyShop() {
  return "ahb_shop_v1_" + _getActiveRootId();
}

function _cacheKeyProducts() {
  return "ahb_prod_v1_" + _getActiveRootId();
}

function _cacheGetJson(key) {
  try {
    var raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function _cachePutJson(key, obj, ttlSeconds) {
  try {
    var raw = JSON.stringify(obj);
    if (raw.length < 95000) {
      CacheService.getScriptCache().put(key, raw, ttlSeconds || CACHE_TTL_SECONDS);
    }
  } catch (e) {}
}

function _cacheRemove(key) {
  try {
    CacheService.getScriptCache().remove(key);
  } catch (e) {}
}

function _withScriptLock(fn, timeoutMs) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(timeoutMs || 15000);
  } catch (e) {
    throw new Error("System is busy handling other requests. Please try again.");
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

// =========================================================
// AUTH & HMAC TOKEN HELPERS
// =========================================================
function _bytesToHex(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    out += ("0" + (b & 0xff).toString(16)).slice(-2);
  }
  return out;
}

function _constantTimeEqual(a, b) {
  var sa = String(a || "");
  var sb = String(b || "");
  if (sa.length !== sb.length || sa.length === 0) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function _getSessionSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("Session Secret");
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
    props.setProperty("Session Secret", secret);
  }
  return secret;
}

function _signHmacHex(message) {
  var sigBytes = Utilities.computeHmacSha256Signature(String(message), _getSessionSecret());
  return _bytesToHex(sigBytes);
}

function _issueAdminToken() {
  var expiresAt = Date.now() + ADMIN_TOKEN_TTL_MS;
  var nonce = Utilities.getUuid().replace(/-/g, "").slice(0, 12);
  var payload = "adm." + expiresAt + "." + nonce;
  var sig = _signHmacHex(payload);
  return { token: payload + "." + sig, expiresAt: expiresAt };
}

function _verifyAdminToken(token) {
  if (!token || typeof token !== "string") return false;
  var parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "adm") return false;
  var expiresAt = Number(parts[1]);
  if (!expiresAt || Date.now() > expiresAt) return false;
  var payload = parts[0] + "." + parts[1] + "." + parts[2];
  return _constantTimeEqual(parts[3], _signHmacHex(payload));
}

function _verifyAdminPassword(rawPassword) {
  var storedPassword = PropertiesService.getScriptProperties().getProperty("Admin Password");
  var cleanStored = storedPassword ? String(storedPassword).trim() : "";
  var cleanReq = rawPassword !== undefined && rawPassword !== null ? String(rawPassword).trim() : "";
  if (!cleanStored || !cleanReq) return false;
  return _constantTimeEqual(rawPassword, storedPassword) || _constantTimeEqual(cleanReq, cleanStored);
}

function _verifyAdminAuth(req) {
  if (req && req.token && _verifyAdminToken(req.token)) return true;
  if (req && req.password && _verifyAdminPassword(req.password)) return true;
  return false;
}

function _computeOrderToken(orderId) {
  return _signHmacHex("ahb_ord|" + _getActiveRootId() + "|" + String(orderId || "").trim()).slice(0, 32);
}

function _normalizePhone(raw) {
  var digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && digits.indexOf("65") === 0) return digits.slice(2);
  return digits;
}

function _verifyOrderOwnership(orderId, orderToken, rowEmail, rowContact, providedEmail, providedContact) {
  if (orderToken && _constantTimeEqual(orderToken, _computeOrderToken(orderId))) {
    return true;
  }
  var cleanRowEmail = String(rowEmail || "").trim().toLowerCase();
  var cleanProvEmail = String(providedEmail || "").trim().toLowerCase();
  if (cleanRowEmail && cleanProvEmail && cleanRowEmail === cleanProvEmail) {
    return true;
  }
  var cleanRowDigits = _normalizePhone(rowContact);
  var cleanProvDigits = _normalizePhone(providedContact);
  if (cleanRowDigits && cleanProvDigits && (cleanRowDigits === cleanProvDigits || (cleanProvDigits.length >= 4 && cleanRowDigits.endsWith(cleanProvDigits)))) {
    return true;
  }
  return false;
}

// =========================================================
// ENTRY POINT (POST API)
// =========================================================
function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.rootFolderId) {
      _activeRootFolderId = req.rootFolderId;
    }
    var data = null;

    if (req.action === "ADMIN_LOGIN") {
      if (!_verifyAdminPassword(req.password)) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          isAuthError: true,
          message: "Invalid Admin Password"
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var issued = _issueAdminToken();
      var mailDiag = _getEmailDiagnostics();
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        token: issued.token,
        expiresAt: issued.expiresAt,
        emailQuota: mailDiag.authorized ? mailDiag.remainingDailyQuota : null,
        emailAuthorized: mailDiag.authorized,
        emailError: mailDiag.error || null,
        senderEmail: mailDiag.senderEmail || ""
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (req.action === "VERIFY_ADMIN_TOKEN") {
      var valid = _verifyAdminAuth(req);
      return ContentService.createTextOutput(JSON.stringify({
        success: valid,
        data: { authenticated: valid }
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (req.action && req.action.indexOf("ADMIN_") === 0) {
      if (!_verifyAdminAuth(req)) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          isAuthError: true,
          message: "Invalid or expired Admin session"
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    switch (req.action) {
      case "INIT":
        data = getStorefrontInit(Boolean(req.forceRefresh));
        break;
      case "GET_PRODUCTS":
        data = getProducts(Boolean(req.forceRefresh));
        break;
      case "SUBMIT_ORDER":
        data = submitOrder(req.order);
        break;
      case "UPDATE_ORDER_PROOF":
        data = updateOrderProof(req.orderId, req.customerName, req.email, req.paymentProofBase64, req.mimeType, req.orderToken, req.contact);
        break;
      case "CHECK_PENDING_ORDERS":
        data = checkPendingOrders(req.orders);
        break;
      case "LOOKUP_MY_ORDERS":
        data = lookupCustomerOrdersByContact(req.email, req.contact);
        break;
      case "CUSTOMER_EDIT_ORDER":
        data = customerEditOrder(req.orderId, req.email, req.contact, req.orderToken, req.updatedData);
        break;
      case "ADMIN_GET_QUOTA":
        data = _getEmailDiagnostics();
        break;
      case "ADMIN_TEST_EMAIL":
        data = sendTestEmail(req.toEmail);
        break;
      case "ADMIN_SAVE_SHOP":
        data = saveShopSettings(req.payload);
        break;
      case "ADMIN_SAVE_PRODUCT":
        data = saveProduct(req.product);
        break;
      case "ADMIN_DELETE_PRODUCT":
        data = deleteProduct(req.productId);
        break;
      case "ADMIN_REORDER_PRODUCTS":
        data = reorderProducts(req.productIds);
        break;
      case "ADMIN_GET_ORDERS":
        data = getOrders();
        break;
      case "ADMIN_UPDATE_ORDER":
        data = updateOrderStatus(req.orderId, req.status);
        break;
      case "ADMIN_UPDATE_ORDER_REMARKS":
        data = updateOrderRemarks(req.orderId, req.remarks);
        break;
      case "ADMIN_UPDATE_ORDER_PAYMENT":
        data = updateOrderPaymentStatus(req.orderId, req.isConfirmed, req.sendEmail);
        break;
      case "ADMIN_UPDATE_RECEIPT":
        data = adminUpdateReceipt(req.orderId, req.customerName, req.paymentProofBase64, req.mimeType, req.remove);
        break;
      case "ADMIN_ADD_ORDER_DOCUMENT":
        data = adminAddOrderDocument(req.orderId, req.customerName, req.fileName, req.label, req.fileBase64, req.mimeType);
        break;
      case "ADMIN_DELETE_ORDER_DOCUMENT":
        data = adminDeleteOrderDocument(req.orderId, req.docId);
        break;
      case "ADMIN_EDIT_ORDER":
        data = editOrder(req.orderId, req.updatedData);
        break;
      case "ADMIN_RESEND_EMAIL":
        data = resendOrderEmail(req.orderId);
        break;
      case "ADMIN_DELETE_ORDER":
        data = deleteOrder(req.orderId);
        break;
      case "ADMIN_EXPORT_BAKE_SHEET":
        data = exportBakeSheet(req.itemStats);
        break;
      case "ADMIN_GET_BAKE_SHEETS_FOLDER":
        data = getBakeSheetsFolderUrl();
        break;
      default:
        throw new Error("Unknown action: " + req.action);
    }

    return ContentService.createTextOutput(JSON.stringify({ success: true, data: data }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, message: err && err.message ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// =========================================================
// DRIVE & SHEETS STRUCTURE (SINGLE BAKERY SHOP)
// =========================================================
function getRootFolder() {
  return DriveApp.getFolderById(_getActiveRootId());
}

function _getOrCreateSubfolder(name) {
  var root = getRootFolder();
  var it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

function _defaultSocialLinks() {
  return {
    instagram: "",
    tiktok: "",
    facebook: "",
    threads: "",
    xiaohongshu: "",
    youtube: "",
    website: "",
    custom: []
  };
}

function _sanitizeSocialUrl(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  if (/^(javascript|data|vbscript):/i.test(s)) return "";
  if (!/^https?:\/\//i.test(s)) {
    s = "https://" + s.replace(/^\/+/, "");
  }
  return s;
}

function _normalizeSocialLinks(raw) {
  var obj = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch (e) { obj = {}; }
  }
  if (!obj || typeof obj !== "object") obj = {};
  var customRaw = Array.isArray(obj.custom) ? obj.custom : [];
  var custom = [];
  for (var i = 0; i < customRaw.length; i++) {
    var item = customRaw[i];
    if (!item) continue;
    var label = String(item.label || "").trim().slice(0, 40);
    var url = _sanitizeSocialUrl(item.url);
    if (label && url) {
      custom.push({ label: label, url: url });
    }
  }
  return {
    instagram: _sanitizeSocialUrl(obj.instagram),
    tiktok: _sanitizeSocialUrl(obj.tiktok),
    facebook: _sanitizeSocialUrl(obj.facebook),
    threads: _sanitizeSocialUrl(obj.threads),
    xiaohongshu: _sanitizeSocialUrl(obj.xiaohongshu),
    youtube: _sanitizeSocialUrl(obj.youtube),
    website: _sanitizeSocialUrl(obj.website),
    custom: custom
  };
}

function _defaultShopSettings() {
  return {
    shopName: "Alicia Ho Bakery",
    tagline: "Small-batch handcrafted bakes, freshly made to order",
    shopType: "online", // 'online' (pre-order) or 'retail' (walk-in pop-up)
    isOpen: true,
    closingDate: "",
    collectionInfo: "Self-collection details will be shared upon order confirmation.",
    allowDelivery: true,
    paynowNumber: "",
    supportWhatsApp: "",
    bannerImageId: "",
    infoHtml: "<p>Welcome to <strong>Alicia Ho Bakery</strong>! Browse our fresh seasonal bakes below and place your order with PayNow.</p>",
    emailProcessing: "Thank you for your order with Alicia Ho Bakery! We have received your payment screenshot and will verify it shortly.",
    emailConfirmed: "Your payment is confirmed! We can't wait to bake your order fresh for you.",
    emailFooter: "With warmth & butter, Alicia Ho Bakery",
    summaryImageId: "",
    summaryImageName: "",
    summaryPdfId: "",
    summaryPdfName: "",
    ordersSheetId: "",
    socialLinks: _defaultSocialLinks()
  };
}

function getSettingsSheet() {
  var root = getRootFolder();
  var files = root.getFilesByName("Shop_Settings");
  var ss = null;
  if (files.hasNext()) {
    ss = SpreadsheetApp.open(files.next());
  } else {
    ss = SpreadsheetApp.create("Shop_Settings");
    DriveApp.getFileById(ss.getId()).moveTo(root);
    var sheet = ss.getSheets()[0];
    sheet.setName("Settings");
    sheet.appendRow(["Key", "Value"]);
    sheet.setFrozenRows(1);
    var defaults = _defaultShopSettings();
    var rows = [
      ["shopName", defaults.shopName],
      ["tagline", defaults.tagline],
      ["shopType", defaults.shopType],
      ["isOpen", "true"],
      ["closingDate", defaults.closingDate],
      ["collectionInfo", defaults.collectionInfo],
      ["allowDelivery", "true"],
      ["paynowNumber", defaults.paynowNumber],
      ["supportWhatsApp", defaults.supportWhatsApp],
      ["bannerImageId", defaults.bannerImageId],
      ["infoHtml", defaults.infoHtml],
      ["emailProcessing", defaults.emailProcessing],
      ["emailConfirmed", defaults.emailConfirmed],
      ["emailFooter", defaults.emailFooter],
      ["summaryImageId", defaults.summaryImageId],
      ["summaryImageName", defaults.summaryImageName],
      ["summaryPdfId", defaults.summaryPdfId],
      ["summaryPdfName", defaults.summaryPdfName],
      ["ordersSheetId", ""],
      ["socialLinksJson", JSON.stringify(defaults.socialLinks)]
    ];
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
    SpreadsheetApp.flush();
  }
  return ss.getSheetByName("Settings") || ss.getSheets()[0];
}

function getOrdersSheetId() {
  var root = getRootFolder();
  var files = root.getFilesByName("Shop_Orders");
  if (files.hasNext()) {
    return files.next().getId();
  }
  return _withScriptLock(function () {
    var recheck = root.getFilesByName("Shop_Orders");
    if (recheck.hasNext()) return recheck.next().getId();

    var ss = SpreadsheetApp.create("Shop_Orders");
    DriveApp.getFileById(ss.getId()).moveTo(root);
    var sheet = ss.getSheets()[0];
    sheet.setName("Orders");
    var headers = _orderSheetDefaultHeaders();
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);

    var delSheet = ss.insertSheet("Deleted Orders");
    delSheet.appendRow(headers);
    delSheet.setFrozenRows(1);

    SpreadsheetApp.flush();
    return ss.getId();
  });
}

function getShopSettings(forceRefresh) {
  var cacheKey = _cacheKeyShop();
  if (!forceRefresh) {
    var cached = _cacheGetJson(cacheKey);
    if (cached && cached.shopName) return cached;
  }

  var sheet = getSettingsSheet();
  var lastRow = sheet.getLastRow();
  var map = {};
  if (lastRow >= 2) {
    var vals = sheet.getRange(2, 1, lastRow - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      var k = String(vals[i][0] || "").trim();
      if (!k) continue;
      var v = vals[i][1];
      if (v instanceof Date) {
        v = Utilities.formatDate(v, "Asia/Singapore", "yyyy-MM-dd");
      }
      map[k] = v;
    }
  }

  var defaults = _defaultShopSettings();
  var ordersSheetId = String(map.ordersSheetId || "").trim();
  if (!ordersSheetId) {
    ordersSheetId = getOrdersSheetId();
  }

  var shop = {
    shopName: String(map.shopName !== undefined && map.shopName !== "" ? map.shopName : defaults.shopName),
    tagline: String(map.tagline !== undefined ? map.tagline : defaults.tagline),
    shopType: String(map.shopType || "online"),
    isOpen: map.isOpen === true || String(map.isOpen).toLowerCase() === "true",
    closingDate: String(map.closingDate || ""),
    collectionInfo: String(map.collectionInfo !== undefined ? map.collectionInfo : defaults.collectionInfo),
    allowDelivery: map.allowDelivery === undefined ? true : (map.allowDelivery === true || String(map.allowDelivery).toLowerCase() === "true"),
    paynowNumber: String(map.paynowNumber || ""),
    supportWhatsApp: String(map.supportWhatsApp || ""),
    bannerImageId: String(map.bannerImageId || ""),
    infoHtml: String(map.infoHtml !== undefined ? map.infoHtml : defaults.infoHtml),
    emailProcessing: String(map.emailProcessing !== undefined ? map.emailProcessing : defaults.emailProcessing),
    emailConfirmed: String(map.emailConfirmed !== undefined ? map.emailConfirmed : defaults.emailConfirmed),
    emailFooter: String(map.emailFooter !== undefined ? map.emailFooter : defaults.emailFooter),
    summaryImageId: String(map.summaryImageId || ""),
    summaryImageName: String(map.summaryImageName || ""),
    summaryPdfId: String(map.summaryPdfId || ""),
    summaryPdfName: String(map.summaryPdfName || ""),
    ordersSheetId: ordersSheetId,
    socialLinks: _normalizeSocialLinks(map.socialLinksJson)
  };

  _cachePutJson(cacheKey, shop);
  return shop;
}

function getStorefrontInit(forceRefresh) {
  var shop = getShopSettings(forceRefresh);
  var products = getProducts(forceRefresh);
  return {
    env: typeof APP_ENV !== "undefined" ? APP_ENV : "Prod",
    shop: shop,
    products: products
  };
}

function saveShopSettings(payload) {
  if (!payload || typeof payload !== "object") throw new Error("Settings payload required.");

  return _withScriptLock(function () {
    var root = getRootFolder();
    var current = getShopSettings(true);
    var next = Object.assign({}, current);

    if (payload.imageBase64) {
      var blob = Utilities.newBlob(
        Utilities.base64Decode(payload.imageBase64.includes(",") ? payload.imageBase64.split(",")[1] : payload.imageBase64),
        payload.mimeType || "image/jpeg",
        "Banner_" + Date.now()
      );
      var file = root.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      next.bannerImageId = file.getId();
    }
    if (payload.removeBannerImage) {
      next.bannerImageId = "";
    }

    if (payload.summaryImageBase64) {
      var ext = payload.summaryImageMimeType === "image/png" ? "png" : "jpg";
      var sBlob = Utilities.newBlob(
        Utilities.base64Decode(payload.summaryImageBase64.includes(",") ? payload.summaryImageBase64.split(",")[1] : payload.summaryImageBase64),
        payload.summaryImageMimeType || "image/jpeg",
        "MenuPoster_" + Date.now() + "." + ext
      );
      var sFile = root.createFile(sBlob);
      sFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      next.summaryImageId = sFile.getId();
      next.summaryImageName = payload.summaryImageName || "Menu Poster";
    }
    if (payload.removeSummaryImage) {
      next.summaryImageId = "";
      next.summaryImageName = "";
    }

    if (payload.summaryPdfBase64) {
      var pBlob = Utilities.newBlob(
        Utilities.base64Decode(payload.summaryPdfBase64.includes(",") ? payload.summaryPdfBase64.split(",")[1] : payload.summaryPdfBase64),
        payload.summaryPdfMimeType || "application/pdf",
        "MenuPdf_" + Date.now() + ".pdf"
      );
      var pFile = root.createFile(pBlob);
      pFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      next.summaryPdfId = pFile.getId();
      next.summaryPdfName = payload.summaryPdfName || "Bakery Menu PDF";
    }
    if (payload.removeSummaryPdf) {
      next.summaryPdfId = "";
      next.summaryPdfName = "";
    }

    if (payload.shopName !== undefined) next.shopName = String(payload.shopName).trim() || "Alicia Ho Bakery";
    if (payload.tagline !== undefined) next.tagline = String(payload.tagline).trim();
    if (payload.shopType !== undefined) next.shopType = payload.shopType === "retail" ? "retail" : "online";
    if (payload.isOpen !== undefined) next.isOpen = Boolean(payload.isOpen);
    if (payload.closingDate !== undefined) next.closingDate = String(payload.closingDate || "").trim();
    if (payload.collectionInfo !== undefined) next.collectionInfo = String(payload.collectionInfo || "").trim();
    if (payload.allowDelivery !== undefined) next.allowDelivery = Boolean(payload.allowDelivery);
    if (payload.paynowNumber !== undefined) next.paynowNumber = String(payload.paynowNumber || "").trim();
    if (payload.supportWhatsApp !== undefined) next.supportWhatsApp = String(payload.supportWhatsApp || "").trim();
    if (payload.infoHtml !== undefined) next.infoHtml = String(payload.infoHtml || "");
    if (payload.emailProcessing !== undefined) next.emailProcessing = String(payload.emailProcessing || "");
    if (payload.emailConfirmed !== undefined) next.emailConfirmed = String(payload.emailConfirmed || "");
    if (payload.emailFooter !== undefined) next.emailFooter = String(payload.emailFooter || "");
    if (payload.socialLinks !== undefined) next.socialLinks = _normalizeSocialLinks(payload.socialLinks);

    var sheet = getSettingsSheet();
    var rows = [
      ["shopName", next.shopName],
      ["tagline", next.tagline],
      ["shopType", next.shopType],
      ["isOpen", next.isOpen ? "true" : "false"],
      ["closingDate", next.closingDate],
      ["collectionInfo", next.collectionInfo],
      ["allowDelivery", next.allowDelivery ? "true" : "false"],
      ["paynowNumber", next.paynowNumber],
      ["supportWhatsApp", next.supportWhatsApp],
      ["bannerImageId", next.bannerImageId],
      ["infoHtml", next.infoHtml],
      ["emailProcessing", next.emailProcessing],
      ["emailConfirmed", next.emailConfirmed],
      ["emailFooter", next.emailFooter],
      ["summaryImageId", next.summaryImageId],
      ["summaryImageName", next.summaryImageName],
      ["summaryPdfId", next.summaryPdfId],
      ["summaryPdfName", next.summaryPdfName],
      ["ordersSheetId", next.ordersSheetId || getOrdersSheetId()],
      ["socialLinksJson", JSON.stringify(next.socialLinks)]
    ];

    var existingLastRow = sheet.getLastRow();
    if (existingLastRow > 1) {
      sheet.getRange(2, 1, existingLastRow - 1, 2).clearContent();
    }
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
    SpreadsheetApp.flush();

    _cachePutJson(_cacheKeyShop(), next);
    return {
      env: typeof APP_ENV !== "undefined" ? APP_ENV : "Prod",
      shop: next,
      products: getProducts(false)
    };
  });
}

// =========================================================
// BAKERY MENU / PRODUCTS
// =========================================================
function _normalizeProduct(p) {
  var priceNum = Number(p.price);
  return {
    id: String(p.id || ""),
    name: String(p.name || ""),
    category: String(p.category || "Signature Bakes").trim() || "Signature Bakes",
    description: String(p.description || ""),
    price: isFinite(priceNum) ? priceNum : 0,
    imageId: p.imageId || "",
    isAvailable: p.isAvailable !== false,
    stockLimit: (p.stockLimit !== undefined && p.stockLimit !== null && p.stockLimit !== "" && Number(p.stockLimit) > 0)
      ? parseInt(p.stockLimit, 10)
      : null
  };
}

function getProducts(forceRefresh) {
  var cacheKey = _cacheKeyProducts();
  if (!forceRefresh) {
    var cached = _cacheGetJson(cacheKey);
    if (Array.isArray(cached)) return cached;
  }

  var pFolder = _getOrCreateSubfolder("Products");
  var pFiles = pFolder.getFilesByName("products.json");
  if (pFiles.hasNext()) {
    var pFile = pFiles.next();
    var raw = JSON.parse(pFile.getBlob().getDataAsString() || "[]");
    var normalized = (Array.isArray(raw) ? raw : []).map(_normalizeProduct);
    _cachePutJson(cacheKey, normalized);
    return normalized;
  }

  pFolder.createFile("products.json", "[]", MimeType.PLAIN_TEXT);
  _cachePutJson(cacheKey, []);
  return [];
}

function saveProduct(productData) {
  if (!productData || !String(productData.name || "").trim()) {
    throw new Error("Item name is required.");
  }
  var parsedPrice = Number(productData.price);
  if (!isFinite(parsedPrice) || parsedPrice < 0) {
    throw new Error("Price must be a valid non-negative number.");
  }

  return _withScriptLock(function () {
    var pFolder = _getOrCreateSubfolder("Products");
    var products = [];
    var pFiles = pFolder.getFilesByName("products.json");
    var pFile = null;
    if (pFiles.hasNext()) {
      pFile = pFiles.next();
      products = JSON.parse(pFile.getBlob().getDataAsString() || "[]");
    }

    var nextData = {
      id: productData.id || ("bake_" + Date.now()),
      name: String(productData.name).trim(),
      category: String(productData.category || "Signature Bakes").trim() || "Signature Bakes",
      description: String(productData.description || "").trim(),
      price: parsedPrice,
      isAvailable: productData.isAvailable !== false,
      stockLimit: (productData.stockLimit !== undefined && productData.stockLimit !== null && productData.stockLimit !== "" && Number(productData.stockLimit) > 0)
        ? parseInt(productData.stockLimit, 10)
        : null
    };

    if (productData.imageBase64) {
      var blob = Utilities.newBlob(
        Utilities.base64Decode(productData.imageBase64.includes(",") ? productData.imageBase64.split(",")[1] : productData.imageBase64),
        productData.mimeType || "image/jpeg",
        "Bake_" + Date.now()
      );
      var imgFile = pFolder.createFile(blob);
      imgFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      nextData.imageId = imgFile.getId();
    } else if (productData.removeImage) {
      nextData.imageId = "";
    }

    var idx = products.findIndex(function (p) { return p.id === nextData.id; });
    if (idx > -1) {
      if (nextData.imageId === undefined) nextData.imageId = products[idx].imageId || "";
      products[idx] = _normalizeProduct(Object.assign({}, products[idx], nextData));
    } else {
      if (nextData.imageId === undefined) nextData.imageId = "";
      products.push(_normalizeProduct(nextData));
    }

    if (pFile) pFile.setContent(JSON.stringify(products));
    else pFolder.createFile("products.json", JSON.stringify(products), MimeType.PLAIN_TEXT);

    _cachePutJson(_cacheKeyProducts(), products);
    return products;
  });
}

function deleteProduct(productId) {
  return _withScriptLock(function () {
    var pFolder = _getOrCreateSubfolder("Products");
    var pFiles = pFolder.getFilesByName("products.json");
    if (!pFiles.hasNext()) return [];
    var pFile = pFiles.next();
    var products = JSON.parse(pFile.getBlob().getDataAsString() || "[]");
    products = products.filter(function (p) { return p.id !== productId; });
    pFile.setContent(JSON.stringify(products));
    _cachePutJson(_cacheKeyProducts(), products);
    return products;
  });
}

function reorderProducts(productIds) {
  return _withScriptLock(function () {
    var pFolder = _getOrCreateSubfolder("Products");
    var pFiles = pFolder.getFilesByName("products.json");
    if (!pFiles.hasNext()) return [];
    var pFile = pFiles.next();
    var products = JSON.parse(pFile.getBlob().getDataAsString() || "[]");

    var reordered = [];
    (productIds || []).forEach(function (id) {
      var p = products.find(function (prod) { return prod.id === id; });
      if (p) reordered.push(p);
    });
    products.forEach(function (p) {
      if ((productIds || []).indexOf(p.id) === -1) reordered.push(p);
    });

    pFile.setContent(JSON.stringify(reordered));
    _cachePutJson(_cacheKeyProducts(), reordered);
    return reordered;
  });
}

// =========================================================
// ORDERS SHEET HELPERS
// =========================================================
function _orderSheetDefaultHeaders() {
  return [
    "Order ID", "Date", "Item Name", "Price", "Qty", "Total",
    "Customer Name", "Contact", "Email",
    "Fulfilment Method", "Delivery Address", "Preferred Date", "Special Requests",
    "Image URL", "Status", "Payment Confirmed", "Remarks", "Documents"
  ];
}

function _ensureOrderSheetHeaders(sheet) {
  var defaults = _orderSheetDefaultHeaders();
  var lastCol = Math.max(sheet.getLastColumn(), defaults.length);
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var changed = false;
  for (var i = 0; i < defaults.length; i++) {
    if (!headerRow[i] || String(headerRow[i]).trim() === "") {
      headerRow[i] = defaults[i];
      changed = true;
    }
  }
  if (changed) {
    sheet.getRange(1, 1, 1, headerRow.length).setValues([headerRow]);
  }
  return headerRow;
}

function _getOrderColMap(headerRow) {
  var findCol = function (regex, fallback) {
    var idx = headerRow.findIndex(function (h) { return regex.test(String(h).trim()); });
    return idx >= 0 ? idx : fallback;
  };
  return {
    idCol: findCol(/order\s*id/i, 0),
    dateCol: findCol(/^date/i, 1),
    itemCol: findCol(/item\s*name|^item$/i, 2),
    priceCol: findCol(/price|unit\s*price/i, 3),
    qtyCol: findCol(/qty|quantity/i, 4),
    totalCol: findCol(/^total|subtotal/i, 5),
    custCol: findCol(/customer\s*name|^customer$/i, 6),
    contactCol: findCol(/contact|phone|mobile/i, 7),
    emailCol: findCol(/email/i, 8),
    fulfilmentCol: findCol(/fulfilment|method|pickup/i, 9),
    addressCol: findCol(/delivery\s*address|address/i, 10),
    prefDateCol: findCol(/preferred\s*date|bake\s*date|collection\s*date/i, 11),
    notesCol: findCol(/special\s*request|dietary|customer\s*notes/i, 12),
    imgCol: findCol(/image|receipt|proof/i, 13),
    statusCol: findCol(/status/i, 14),
    payCol: findCol(/payment.*confirm|paid/i, 15),
    remarksCol: findCol(/remark/i, 16),
    docsCol: findCol(/document|attachment|files/i, 17)
  };
}

function _parseOrderDocuments(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  var str = String(raw).trim();
  if (!str) return [];
  try {
    var parsed = JSON.parse(str);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function _isShopCurrentlyOpen(shop) {
  if (!shop || !shop.isOpen) return false;
  if (shop.closingDate) {
    var tz = Session.getScriptTimeZone() || "Asia/Singapore";
    var todayStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    var closeStr = String(shop.closingDate).substring(0, 10);
    if (todayStr > closeStr) return false;
  }
  return true;
}

// =========================================================
// CUSTOMER ORDERING & LOOKUP
// =========================================================
function submitOrder(data) {
  var shop = getShopSettings(false);
  if (!_isShopCurrentlyOpen(shop)) {
    throw new Error("The bakery is currently closed for new orders.");
  }
  if (!data || !Array.isArray(data.cart) || data.cart.length === 0) {
    throw new Error("Your cart cannot be empty.");
  }

  var catalog = getProducts(false);
  var byId = {};
  var byName = {};
  catalog.forEach(function (p) {
    if (p.id) byId[p.id] = p;
    if (p.name) byName[p.name.toLowerCase()] = p;
  });

  var validatedCart = [];
  var serverTotal = 0;
  for (var c = 0; c < data.cart.length; c++) {
    var rawItem = data.cart[c];
    var qty = parseInt(rawItem.qty, 10);
    if (!isFinite(qty) || qty <= 0) continue;
    var match = (rawItem.id && byId[rawItem.id]) || (rawItem.name && byName[String(rawItem.name).toLowerCase()]);
    if (!match) throw new Error("Item no longer on menu: " + (rawItem.name || rawItem.id));
    if (match.isAvailable === false) throw new Error("Sorry, \"" + match.name + "\" is sold out.");
    var lineTotal = Math.round(match.price * qty * 100) / 100;
    validatedCart.push({
      id: match.id,
      name: match.name,
      price: match.price,
      qty: qty,
      total: lineTotal,
      stockLimit: match.stockLimit
    });
    serverTotal += lineTotal;
  }
  if (validatedCart.length === 0) throw new Error("Please select at least one valid item.");
  serverTotal = Math.round(serverTotal * 100) / 100;

  var imageUrl = "No Image";
  if (data.paymentProofBase64) {
    var rFolder = _getOrCreateSubfolder("Receipts");
    var blob = Utilities.newBlob(
      Utilities.base64Decode(data.paymentProofBase64.includes(",") ? data.paymentProofBase64.split(",")[1] : data.paymentProofBase64),
      data.mimeType || "image/jpeg",
      "Receipt_" + (data.customerName || "Customer") + "_" + Date.now()
    );
    var file = rFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    imageUrl = file.getUrl();
  }

  var fallbackRef = Math.random().toString(36).substring(2, 8).toUpperCase();
  var orderId = data.orderId || ("AHB-" + fallbackRef);
  var orderToken = _computeOrderToken(orderId);
  var nowDate = new Date();

  var fulfilmentMethod = String(data.fulfilmentMethod || "Self-Collection").trim();
  var deliveryAddress = fulfilmentMethod === "Delivery" ? String(data.deliveryAddress || "").trim() : "";
  var preferredDate = String(data.preferredDate || "").trim();
  var specialRequests = String(data.specialRequests || "").trim();

  var rows = validatedCart.map(function (item) {
    return [
      orderId, nowDate, item.name, item.price, item.qty, item.total,
      String(data.customerName || "").trim(),
      "'" + String(data.contact || "").trim(),
      String(data.email || "").trim(),
      fulfilmentMethod,
      deliveryAddress,
      preferredDate,
      specialRequests,
      imageUrl,
      data.paymentProofBase64 ? "Pending" : "Awaiting Payment",
      false,
      "",
      ""
    ];
  });

  var sheetId = getOrdersSheetId();
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];

  _withScriptLock(function () {
    _ensureOrderSheetHeaders(sheet);
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var existing = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
      var soldCounts = {};
      for (var r = 0; r < existing.length; r++) {
        var rOrd = String(existing[r][0] || "").trim();
        if (rOrd === String(orderId).trim()) continue;
        var rName = String(existing[r][2] || "").trim().toLowerCase();
        var rQty = parseInt(existing[r][4], 10) || 0;
        if (rName) soldCounts[rName] = (soldCounts[rName] || 0) + rQty;
      }
      for (var v = 0; v < validatedCart.length; v++) {
        var it = validatedCart[v];
        if (it.stockLimit && it.stockLimit > 0) {
          var alreadySold = soldCounts[it.name.toLowerCase()] || 0;
          if (alreadySold + it.qty > it.stockLimit) {
            var remaining = Math.max(0, it.stockLimit - alreadySold);
            throw new Error("Only " + remaining + " left in this batch for \"" + it.name + "\".");
          }
        }
      }
      for (var i = existing.length - 1; i >= 0; i--) {
        if (existing[i][0] && String(existing[i][0]).trim() === String(orderId).trim()) {
          sheet.deleteRow(i + 2);
        }
      }
    }
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    SpreadsheetApp.flush();
  }, 15000);

  var emailStatus = "Not Sent";
  var cleanEmail = _sanitizeEmail(data.email);
  if (data.paymentProofBase64 && cleanEmail) {
    emailStatus = _sendOrderEmail(cleanEmail, orderId, data.customerName, validatedCart, serverTotal, shop, "PROCESSING", {
      fulfilmentMethod: fulfilmentMethod,
      deliveryAddress: deliveryAddress,
      preferredDate: preferredDate,
      specialRequests: specialRequests
    });
  }

  return {
    orderId: orderId,
    orderToken: orderToken,
    totalAmount: serverTotal,
    items: validatedCart,
    emailStatus: emailStatus
  };
}

function getOrders() {
  var sheetId = getOrdersSheetId();
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var headerRow = _ensureOrderSheetHeaders(sheet);
  var cols = _getOrderColMap(headerRow);
  var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
  var data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var orders = {};

  data.forEach(function (row) {
    var id = row[cols.idCol];
    if (!id || String(id).trim() === "" || String(id).trim().toLowerCase() === "order id") return;
    var cleanId = String(id).trim();
    var isPaid = row[cols.payCol] === true || String(row[cols.payCol]).toLowerCase() === "true" || String(row[cols.payCol]).toLowerCase() === "yes";
    var remarkVal = row[cols.remarksCol] !== undefined && row[cols.remarksCol] !== null ? String(row[cols.remarksCol]).trim() : "";
    var docsVal = _parseOrderDocuments(row[cols.docsCol]);
    var prefDateVal = row[cols.prefDateCol] instanceof Date
      ? Utilities.formatDate(row[cols.prefDateCol], "Asia/Singapore", "yyyy-MM-dd")
      : String(row[cols.prefDateCol] || "").trim();

    if (!orders[cleanId]) {
      orders[cleanId] = {
        orderId: cleanId,
        date: row[cols.dateCol],
        customer: String(row[cols.custCol] || ""),
        contact: row[cols.contactCol] ? String(row[cols.contactCol]).replace(/^'/, "") : "",
        email: String(row[cols.emailCol] || ""),
        fulfilmentMethod: String(row[cols.fulfilmentCol] || "Self-Collection"),
        deliveryAddress: String(row[cols.addressCol] || ""),
        preferredDate: prefDateVal,
        specialRequests: String(row[cols.notesCol] || ""),
        imageUrl: String(row[cols.imgCol] || "No Image"),
        status: String(row[cols.statusCol] || "Pending"),
        paymentConfirmed: isPaid,
        remarks: remarkVal,
        documents: docsVal,
        items: [],
        total: 0
      };
    } else {
      if (isPaid && !orders[cleanId].paymentConfirmed) orders[cleanId].paymentConfirmed = true;
      if (remarkVal && !orders[cleanId].remarks) orders[cleanId].remarks = remarkVal;
      if (docsVal.length > 0 && orders[cleanId].documents.length === 0) orders[cleanId].documents = docsVal;
    }

    var priceVal = parseFloat(row[cols.priceCol]) || 0;
    var qtyVal = parseInt(row[cols.qtyCol], 10) || 0;
    var itemTotal = parseFloat(row[cols.totalCol]) || (priceVal * qtyVal) || 0;
    if (row[cols.itemCol] || qtyVal > 0) {
      orders[cleanId].items.push({ name: String(row[cols.itemCol] || "Bake"), price: priceVal, qty: qtyVal, total: itemTotal });
      orders[cleanId].total += itemTotal;
    }
  });

  return Object.values(orders).sort(function (a, b) { return new Date(b.date) - new Date(a.date); });
}

function lookupCustomerOrdersByContact(email, contact) {
  var cleanEmail = _sanitizeEmail(email);
  var cleanPhone = _normalizePhone(contact);
  if (!cleanEmail) throw new Error("Please enter a valid email address.");
  if (!cleanPhone || cleanPhone.length < 7) throw new Error("Please enter the phone number used for your order.");

  var shop = getShopSettings(false);
  var shopIsOpen = _isShopCurrentlyOpen(shop);
  var orders = getOrders();
  var catalog = shopIsOpen ? getProducts(false) : [];
  var matched = [];

  orders.forEach(function (o) {
    var rowEmail = _sanitizeEmail(o.email);
    var rowPhone = _normalizePhone(o.contact);
    if (!rowEmail || !rowPhone) return;
    if (rowEmail.toLowerCase() !== cleanEmail.toLowerCase()) return;
    if (rowPhone !== cleanPhone) return;

    var hasReceipt = Boolean(o.imageUrl && o.imageUrl !== "No Image");
    var canEdit = shopIsOpen && !o.paymentConfirmed && o.status !== "Collected";
    var canUploadProof = !o.paymentConfirmed && o.status !== "Collected";

    matched.push({
      shopName: shop.shopName,
      shopIsOpen: shopIsOpen,
      paynowNumber: shop.paynowNumber || "",
      supportWhatsApp: shop.supportWhatsApp || "",
      orderId: o.orderId,
      orderToken: _computeOrderToken(o.orderId),
      date: o.date,
      customer: o.customer,
      contact: o.contact,
      email: o.email,
      fulfilmentMethod: o.fulfilmentMethod,
      deliveryAddress: o.deliveryAddress,
      preferredDate: o.preferredDate,
      specialRequests: o.specialRequests,
      items: o.items || [],
      total: Math.round(Number(o.total || 0) * 100) / 100,
      status: o.status || "Pending",
      paymentConfirmed: Boolean(o.paymentConfirmed),
      hasReceipt: hasReceipt,
      canEdit: canEdit,
      canUploadProof: canUploadProof,
      catalog: canEdit ? catalog : []
    });
  });

  return { orders: matched, count: matched.length };
}

function customerEditOrder(orderId, email, contact, orderToken, updatedData) {
  var shop = getShopSettings(false);
  if (!_isShopCurrentlyOpen(shop)) {
    throw new Error("The bakery is currently closed for edits. Please contact us via WhatsApp.");
  }
  var cleanEmail = _sanitizeEmail(email);
  var cleanPhone = _normalizePhone(contact);
  if (!cleanEmail || !cleanPhone) throw new Error("Email and phone number are required.");

  var nextCustomer = String((updatedData && updatedData.customer) || "").trim();
  if (!nextCustomer) throw new Error("Full Name is required.");

  var nextFulfilment = String((updatedData && updatedData.fulfilmentMethod) || "Self-Collection").trim();
  var nextAddress = nextFulfilment === "Delivery" ? String((updatedData && updatedData.deliveryAddress) || "").trim() : "";
  var nextPrefDate = String((updatedData && updatedData.preferredDate) || "").trim();
  var nextNotes = String((updatedData && updatedData.specialRequests) || "").trim();

  var rawItems = (updatedData && Array.isArray(updatedData.items)) ? updatedData.items : [];
  var requestedItems = rawItems.filter(function (i) { return parseInt(i.qty, 10) > 0; });
  if (requestedItems.length === 0) throw new Error("Order must contain at least one item.");

  var catalog = getProducts(false);
  var byId = {};
  var byName = {};
  catalog.forEach(function (p) {
    if (p.id) byId[p.id] = p;
    if (p.name) byName[p.name.toLowerCase()] = p;
  });

  var finalItems = [];
  var serverTotal = 0;
  var emailPayload = null;

  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("Order not found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
    var allData = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    var cleanTargetId = String(orderId || "").trim();

    var existingRowIndices = [];
    var existingByName = {};
    var soldCountsOther = {};

    for (var r = 0; r < allData.length; r++) {
      var rId = String(allData[r][cols.idCol] || "").trim();
      var rItemName = String(allData[r][cols.itemCol] || "").trim();
      var rQty = parseInt(allData[r][cols.qtyCol], 10) || 0;
      if (rId === cleanTargetId) {
        existingRowIndices.push(r + 2);
        if (rItemName) {
          var lk = rItemName.toLowerCase();
          existingByName[lk] = {
            name: rItemName,
            price: parseFloat(allData[r][cols.priceCol]) || 0,
            qty: (existingByName[lk] ? existingByName[lk].qty : 0) + rQty
          };
        }
      } else if (rItemName) {
        var ok = rItemName.toLowerCase();
        soldCountsOther[ok] = (soldCountsOther[ok] || 0) + rQty;
      }
    }

    if (existingRowIndices.length === 0) throw new Error("Order not found.");

    var firstRow = allData[existingRowIndices[0] - 2];
    var rowEmail = _sanitizeEmail(firstRow[cols.emailCol]);
    var rowPhone = _normalizePhone(firstRow[cols.contactCol]);
    var isPaid = firstRow[cols.payCol] === true || String(firstRow[cols.payCol]).toLowerCase() === "true";
    var status = String(firstRow[cols.statusCol] || "");

    if (!rowEmail || rowEmail.toLowerCase() !== cleanEmail.toLowerCase() || !rowPhone || rowPhone !== cleanPhone) {
      throw new Error("Unable to verify order ownership.");
    }
    if (isPaid || status === "Collected") {
      throw new Error("Confirmed or collected orders cannot be edited online.");
    }

    for (var c = 0; c < requestedItems.length; c++) {
      var reqItem = requestedItems[c];
      var qty = parseInt(reqItem.qty, 10);
      var keyName = String(reqItem.name || "").trim().toLowerCase();
      var catMatch = (reqItem.id && byId[reqItem.id]) || (keyName && byName[keyName]);
      var prevMatch = keyName ? existingByName[keyName] : null;
      if (!catMatch && !prevMatch) throw new Error("Item not found: " + (reqItem.name || reqItem.id));

      var itemName = catMatch ? catMatch.name : prevMatch.name;
      var itemPrice = catMatch ? catMatch.price : prevMatch.price;

      if (catMatch && catMatch.isAvailable === false) {
        var prevQty = prevMatch ? prevMatch.qty : 0;
        if (qty > prevQty) throw new Error("\"" + itemName + "\" is sold out.");
      }
      if (catMatch && catMatch.stockLimit && catMatch.stockLimit > 0) {
        var othersSold = soldCountsOther[itemName.toLowerCase()] || 0;
        if (othersSold + qty > catMatch.stockLimit) {
          throw new Error("Only " + Math.max(0, catMatch.stockLimit - othersSold) + " available for \"" + itemName + "\".");
        }
      }

      var lineTotal = Math.round(itemPrice * qty * 100) / 100;
      finalItems.push({ name: itemName, price: itemPrice, qty: qty, total: lineTotal });
      serverTotal += lineTotal;
    }

    serverTotal = Math.round(serverTotal * 100) / 100;
    var date = firstRow[cols.dateCol];
    var storedContact = firstRow[cols.contactCol];
    var storedEmail = firstRow[cols.emailCol];
    var imageUrl = firstRow[cols.imgCol];
    var remarks = firstRow[cols.remarksCol] !== undefined && firstRow[cols.remarksCol] !== null ? String(firstRow[cols.remarksCol]) : "";
    var docsJson = firstRow[cols.docsCol] !== undefined && firstRow[cols.docsCol] !== null ? String(firstRow[cols.docsCol]) : "";

    var i = 0;
    for (; i < finalItems.length; i++) {
      var item = finalItems[i];
      var rowValues = [
        cleanTargetId, date, item.name, item.price, item.qty, item.total,
        nextCustomer, "'" + String(storedContact || cleanPhone).replace(/^'/, ""), storedEmail,
        nextFulfilment, nextAddress, nextPrefDate, nextNotes,
        imageUrl, status, isPaid, remarks, docsJson
      ];
      if (i < existingRowIndices.length) {
        sheet.getRange(existingRowIndices[i], 1, 1, 18).setValues([rowValues]);
      } else {
        var insertAt = existingRowIndices[existingRowIndices.length - 1] + (i - existingRowIndices.length) + 1;
        sheet.insertRowAfter(insertAt - 1);
        sheet.getRange(insertAt, 1, 1, 18).setValues([rowValues]);
      }
    }
    for (var j = existingRowIndices.length - 1; j >= i; j--) {
      sheet.deleteRow(existingRowIndices[j]);
    }
    SpreadsheetApp.flush();

    if (rowEmail) {
      emailPayload = {
        email: rowEmail,
        customer: nextCustomer,
        items: finalItems,
        total: serverTotal,
        meta: { fulfilmentMethod: nextFulfilment, deliveryAddress: nextAddress, preferredDate: nextPrefDate, specialRequests: nextNotes }
      };
    }
  });

  var emailStatus = "Not Sent";
  if (emailPayload) {
    emailStatus = _sendOrderEmail(emailPayload.email, orderId, emailPayload.customer, emailPayload.items, emailPayload.total, shop, "UPDATE", emailPayload.meta);
  }

  return {
    success: true,
    orderId: orderId,
    customer: nextCustomer,
    fulfilmentMethod: nextFulfilment,
    deliveryAddress: nextAddress,
    preferredDate: nextPrefDate,
    specialRequests: nextNotes,
    items: finalItems,
    total: serverTotal,
    emailStatus: emailStatus
  };
}

function updateOrderProof(orderId, customerName, email, paymentProofBase64, mimeType, orderToken, contact) {
  var shop = getShopSettings(false);
  var imageUrl = "No Image";

  if (paymentProofBase64) {
    var rFolder = _getOrCreateSubfolder("Receipts");
    var blob = Utilities.newBlob(
      Utilities.base64Decode(paymentProofBase64.includes(",") ? paymentProofBase64.split(",")[1] : paymentProofBase64),
      mimeType || "image/jpeg",
      "Receipt_" + (customerName || "Customer") + "_" + Date.now()
    );
    var file = rFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    imageUrl = file.getUrl();
  } else if (shop.shopType !== "retail") {
    throw new Error("Please upload your payment screenshot.");
  }

  var cart = [];
  var totalAmount = 0;
  var resolvedEmail = _sanitizeEmail(email);
  var resolvedCustomer = String(customerName || "").trim();
  var meta = {};

  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("Order not found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var numRows = lastRow - 1;
    var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
    var data = sheet.getRange(2, 1, numRows, lastCol).getValues();
    var cleanTargetId = String(orderId).trim();

    var verified = false;
    var modified = false;

    for (var i = 0; i < data.length; i++) {
      if (String(data[i][cols.idCol] || "").trim() === cleanTargetId) {
        var rowEmail = _sanitizeEmail(data[i][cols.emailCol]);
        var rowCustomer = String(data[i][cols.custCol] || "").trim();
        if (!resolvedEmail && rowEmail) resolvedEmail = rowEmail;
        if (!resolvedCustomer && rowCustomer) resolvedCustomer = rowCustomer;

        if (!verified) {
          var isPaid = data[i][cols.payCol] === true || String(data[i][cols.payCol]).toLowerCase() === "true";
          if (isPaid) throw new Error("Payment for this order is already confirmed.");
          var isRetailBlank = shop.shopType === "retail" || (!rowEmail && !String(data[i][cols.contactCol] || "").replace(/^'/, ""));
          if (!isRetailBlank && !_verifyOrderOwnership(cleanTargetId, orderToken, data[i][cols.emailCol], data[i][cols.contactCol], resolvedEmail, contact)) {
            throw new Error("Unable to verify order ownership.");
          }
          meta = {
            fulfilmentMethod: String(data[i][cols.fulfilmentCol] || ""),
            deliveryAddress: String(data[i][cols.addressCol] || ""),
            preferredDate: data[i][cols.prefDateCol] instanceof Date ? Utilities.formatDate(data[i][cols.prefDateCol], "Asia/Singapore", "yyyy-MM-dd") : String(data[i][cols.prefDateCol] || ""),
            specialRequests: String(data[i][cols.notesCol] || "")
          };
          verified = true;
        }
        if (resolvedEmail) data[i][cols.emailCol] = resolvedEmail;
        data[i][cols.imgCol] = imageUrl;
        data[i][cols.statusCol] = "Pending";
        modified = true;

        var itemPrice = parseFloat(data[i][cols.priceCol]) || 0;
        var itemQty = parseInt(data[i][cols.qtyCol], 10) || 0;
        var itemTotal = parseFloat(data[i][cols.totalCol]) || (itemPrice * itemQty);
        cart.push({ name: data[i][cols.itemCol], price: itemPrice, qty: itemQty });
        totalAmount += itemTotal;
      }
    }

    if (!modified || cart.length === 0) throw new Error("Order not found.");

    sheet.getRange(2, cols.emailCol + 1, numRows, 1).setValues(data.map(function (r) { return [r[cols.emailCol]]; }));
    sheet.getRange(2, cols.imgCol + 1, numRows, 1).setValues(data.map(function (r) { return [r[cols.imgCol]]; }));
    sheet.getRange(2, cols.statusCol + 1, numRows, 1).setValues(data.map(function (r) { return [r[cols.statusCol]]; }));
    SpreadsheetApp.flush();
  });

  var emailStatus = "Not Sent";
  if (resolvedEmail) {
    emailStatus = _sendOrderEmail(resolvedEmail, orderId, resolvedCustomer, cart, totalAmount, shop, "PROCESSING", meta);
  }

  return { success: true, imageUrl: imageUrl, emailStatus: emailStatus, recipient: resolvedEmail };
}

function checkPendingOrders(ordersToCheck) {
  var results = {};
  if (!ordersToCheck || !ordersToCheck.length) return results;

  try {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      ordersToCheck.forEach(function (p) { if (p && p.orderId) results[p.orderId] = true; });
      return results;
    }

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
    var data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

    ordersToCheck.forEach(function (p) {
      var orderId = String((p && p.orderId) || "").trim();
      if (!orderId) return;
      var matching = data.filter(function (r) { return String(r[cols.idCol] || "").trim() === orderId; });
      if (matching.length === 0) {
        results[orderId] = true;
        return;
      }
      var row = matching[0];
      var isPaid = row[cols.payCol] === true || String(row[cols.payCol]).toLowerCase() === "true" || String(row[cols.payCol]).toLowerCase() === "yes";
      var status = String(row[cols.statusCol] || "").trim();
      var imgUrl = String(row[cols.imgCol] || "").trim();
      var hasReceipt = Boolean(imgUrl && imgUrl !== "No Image");
      if (isPaid || status === "Collected" || hasReceipt) {
        results[orderId] = true;
      }
    });
  } catch (e) {}
  return results;
}

// =========================================================
// ADMIN ORDER OPERATIONS
// =========================================================
function _batchUpdateOrderColumn(orderId, colRegex, defaultColNum, headerLabel, newValue) {
  return _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("No orders found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var targetCol = headerRow.findIndex(function (h) { return colRegex.test(String(h).trim()); }) + 1;
    if (targetCol <= 0) {
      targetCol = defaultColNum;
      sheet.getRange(1, targetCol).setValue(headerLabel);
    }

    var idCol = headerRow.findIndex(function (h) { return /order\s*id/i.test(String(h).trim()); }) + 1;
    if (idCol <= 0) idCol = 1;

    var numRows = lastRow - 1;
    var ids = sheet.getRange(2, idCol, numRows, 1).getValues();
    var colRange = sheet.getRange(2, targetCol, numRows, 1);
    var colVals = colRange.getValues();

    var found = false;
    var cleanTargetId = String(orderId).trim();
    for (var i = 0; i < numRows; i++) {
      if (String(ids[i][0]).trim() === cleanTargetId) {
        colVals[i][0] = newValue;
        found = true;
      }
    }
    if (!found) throw new Error("Order ID not found.");

    colRange.setValues(colVals);
    SpreadsheetApp.flush();
    return true;
  });
}

function updateOrderRemarks(orderId, remarks) {
  var cleanRemarks = remarks !== undefined && remarks !== null ? String(remarks) : "";
  _batchUpdateOrderColumn(orderId, /remark/i, 17, "Remarks", cleanRemarks);
  return { success: true, remarks: cleanRemarks };
}

function updateOrderStatus(orderId, newStatus) {
  _batchUpdateOrderColumn(orderId, /status/i, 15, "Status", newStatus);
  return { success: true };
}

function updateOrderPaymentStatus(orderId, isConfirmed, sendEmail) {
  var emailInfo = null;
  var missingEmailReason = null;

  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("No orders found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var numRows = lastRow - 1;
    var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
    var data = sheet.getRange(2, 1, numRows, lastCol).getValues();
    var payColRange = sheet.getRange(2, cols.payCol + 1, numRows, 1);
    var payColVals = payColRange.getValues();

    var found = false;
    var cleanTargetId = String(orderId).trim();
    var cart = [];
    var totalAmount = 0;
    var customerName = "";
    var email = "";
    var meta = {};

    for (var i = 0; i < numRows; i++) {
      if (String(data[i][cols.idCol] || "").trim() === cleanTargetId) {
        payColVals[i][0] = Boolean(isConfirmed);
        if (!found) {
          meta = {
            fulfilmentMethod: String(data[i][cols.fulfilmentCol] || ""),
            deliveryAddress: String(data[i][cols.addressCol] || ""),
            preferredDate: data[i][cols.prefDateCol] instanceof Date ? Utilities.formatDate(data[i][cols.prefDateCol], "Asia/Singapore", "yyyy-MM-dd") : String(data[i][cols.prefDateCol] || ""),
            specialRequests: String(data[i][cols.notesCol] || "")
          };
        }
        found = true;
        if (!customerName && data[i][cols.custCol]) customerName = String(data[i][cols.custCol]).trim();
        if (!email && data[i][cols.emailCol]) email = _sanitizeEmail(data[i][cols.emailCol]);
        var itemPrice = parseFloat(data[i][cols.priceCol]) || 0;
        var itemQty = parseInt(data[i][cols.qtyCol], 10) || 0;
        var itemTotal = parseFloat(data[i][cols.totalCol]) || (itemPrice * itemQty);
        cart.push({ name: data[i][cols.itemCol], price: itemPrice, qty: itemQty });
        totalAmount += itemTotal;
      }
    }

    if (!found) throw new Error("Order ID not found.");
    payColRange.setValues(payColVals);
    SpreadsheetApp.flush();

    if (isConfirmed && sendEmail) {
      if (email) {
        emailInfo = { email: email, customerName: customerName, cart: cart, totalAmount: totalAmount, meta: meta };
      } else {
        missingEmailReason = "Not Sent: No valid customer email address recorded for this order.";
      }
    }
  });

  var emailStatus = missingEmailReason || "Not Sent";
  if (emailInfo) {
    var shop = getShopSettings(false);
    emailStatus = _sendOrderEmail(emailInfo.email, orderId, emailInfo.customerName, emailInfo.cart, emailInfo.totalAmount, shop, "CONFIRMED", emailInfo.meta);
  }
  return { success: true, emailStatus: emailStatus, recipient: emailInfo ? emailInfo.email : "" };
}

function editOrder(orderId, updatedData) {
  var emailPayload = null;

  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("No orders found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
    var ids = sheet.getRange(2, cols.idCol + 1, lastRow - 1, 1).getValues().flat();

    var existingRowIndices = [];
    for (var r = 0; r < ids.length; r++) {
      if (ids[r] && String(ids[r]).trim() === String(orderId).trim()) {
        existingRowIndices.push(r + 2);
      }
    }
    if (existingRowIndices.length === 0) throw new Error("Order ID not found.");

    var firstRowData = sheet.getRange(existingRowIndices[0], 1, 1, lastCol).getValues()[0];
    var date = firstRowData[cols.dateCol];
    var email = updatedData.email !== undefined ? updatedData.email : firstRowData[cols.emailCol];
    var imageUrl = firstRowData[cols.imgCol];
    var status = firstRowData[cols.statusCol];
    var paymentConfirmed = firstRowData[cols.payCol] === true || String(firstRowData[cols.payCol]).toLowerCase() === "true";
    var remarks = firstRowData[cols.remarksCol] !== undefined && firstRowData[cols.remarksCol] !== null ? String(firstRowData[cols.remarksCol]) : "";
    var docsJson = firstRowData[cols.docsCol] !== undefined && firstRowData[cols.docsCol] !== null ? String(firstRowData[cols.docsCol]) : "";

    var items = (updatedData.items || []).filter(function (item) { return Number(item.qty) > 0; });
    if (items.length === 0) throw new Error("Order must contain at least one item.");

    var fulfilmentMethod = String(updatedData.fulfilmentMethod || "Self-Collection").trim();
    var deliveryAddress = fulfilmentMethod === "Delivery" ? String(updatedData.deliveryAddress || "").trim() : "";
    var preferredDate = String(updatedData.preferredDate || "").trim();
    var specialRequests = String(updatedData.specialRequests || "").trim();

    var i = 0;
    for (; i < items.length; i++) {
      var item = items[i];
      var rowValues = [
        orderId, date, item.name, Number(item.price), parseInt(item.qty, 10), Number(item.total),
        updatedData.customer, "'" + String(updatedData.contact || "").replace(/^'/, ""), email,
        fulfilmentMethod, deliveryAddress, preferredDate, specialRequests,
        imageUrl, status, paymentConfirmed, remarks, docsJson
      ];
      if (i < existingRowIndices.length) {
        sheet.getRange(existingRowIndices[i], 1, 1, 18).setValues([rowValues]);
      } else {
        var insertAt = existingRowIndices[existingRowIndices.length - 1] + (i - existingRowIndices.length) + 1;
        sheet.insertRowAfter(insertAt - 1);
        sheet.getRange(insertAt, 1, 1, 18).setValues([rowValues]);
      }
    }
    for (var j = existingRowIndices.length - 1; j >= i; j--) {
      sheet.deleteRow(existingRowIndices[j]);
    }
    SpreadsheetApp.flush();

    var cleanEmail = _sanitizeEmail(email);
    if (cleanEmail && updatedData.sendEmailType !== "NONE") {
      emailPayload = {
        email: cleanEmail,
        customer: updatedData.customer,
        items: items,
        total: updatedData.total,
        type: updatedData.sendEmailType || "UPDATE",
        meta: { fulfilmentMethod: fulfilmentMethod, deliveryAddress: deliveryAddress, preferredDate: preferredDate, specialRequests: specialRequests }
      };
    }
  });

  var emailStatus = null;
  if (emailPayload) {
    var shop = getShopSettings(false);
    emailStatus = _sendOrderEmail(emailPayload.email, orderId, emailPayload.customer, emailPayload.items, emailPayload.total, shop, emailPayload.type, emailPayload.meta);
  }
  return { success: true, emailStatus: emailStatus };
}

function deleteOrder(orderId) {
  return _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var mainSheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var deleteSheet = ss.getSheetByName("Deleted Orders");
    if (!deleteSheet) {
      deleteSheet = ss.insertSheet("Deleted Orders");
      deleteSheet.appendRow(mainSheet.getRange(1, 1, 1, mainSheet.getLastColumn()).getValues()[0]);
    }

    var lastRow = mainSheet.getLastRow();
    if (lastRow < 2) return { success: true, deletedCount: 0 };

    var lastCol = mainSheet.getLastColumn();
    var allRows = mainSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    var cleanTargetId = String(orderId).trim();
    var deletedRows = [];
    var indicesToDelete = [];

    for (var i = allRows.length - 1; i >= 0; i--) {
      if (allRows[i][0] && String(allRows[i][0]).trim() === cleanTargetId) {
        deletedRows.unshift(allRows[i]);
        indicesToDelete.push(i + 2);
      }
    }
    if (deletedRows.length === 0) throw new Error("Order ID not found.");

    deleteSheet.getRange(deleteSheet.getLastRow() + 1, 1, deletedRows.length, lastCol).setValues(deletedRows);
    for (var d = 0; d < indicesToDelete.length; d++) {
      mainSheet.deleteRow(indicesToDelete[d]);
    }
    SpreadsheetApp.flush();
    return { success: true, deletedCount: deletedRows.length };
  });
}

function resendOrderEmail(orderId) {
  var sheetId = getOrdersSheetId();
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error("No orders found.");

  var headerRow = _ensureOrderSheetHeaders(sheet);
  var cols = _getOrderColMap(headerRow);
  var lastCol = Math.max(sheet.getLastColumn(), headerRow.length, 18);
  var data = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var cleanTargetId = String(orderId).trim();

  var customerName = "";
  var email = "";
  var isPaid = false;
  var items = [];
  var totalAmount = 0;
  var meta = {};

  for (var i = 0; i < data.length; i++) {
    if (String(data[i][cols.idCol] || "").trim() === cleanTargetId) {
      if (items.length === 0) {
        meta = {
          fulfilmentMethod: String(data[i][cols.fulfilmentCol] || ""),
          deliveryAddress: String(data[i][cols.addressCol] || ""),
          preferredDate: data[i][cols.prefDateCol] instanceof Date ? Utilities.formatDate(data[i][cols.prefDateCol], "Asia/Singapore", "yyyy-MM-dd") : String(data[i][cols.prefDateCol] || ""),
          specialRequests: String(data[i][cols.notesCol] || "")
        };
      }
      if (!customerName && data[i][cols.custCol]) customerName = String(data[i][cols.custCol]).trim();
      if (!email && data[i][cols.emailCol]) email = _sanitizeEmail(data[i][cols.emailCol]);
      if (data[i][cols.payCol] === true || String(data[i][cols.payCol]).toLowerCase() === "true") isPaid = true;
      var itemPrice = parseFloat(data[i][cols.priceCol]) || 0;
      var itemQty = parseInt(data[i][cols.qtyCol], 10) || 0;
      var itemTotal = parseFloat(data[i][cols.totalCol]) || (itemPrice * itemQty);
      items.push({ name: data[i][cols.itemCol], price: itemPrice, qty: itemQty });
      totalAmount += itemTotal;
    }
  }
  if (items.length === 0) throw new Error("Order ID not found.");
  if (!email) throw new Error("No valid email address found for this order.");

  var shop = getShopSettings(false);
  var emailStatus = _sendOrderEmail(email, orderId, customerName, items, totalAmount, shop, isPaid ? "CONFIRMED" : "PROCESSING", meta);
  return { emailStatus: emailStatus, recipient: email };
}

function adminUpdateReceipt(orderId, customerName, paymentProofBase64, mimeType, remove) {
  var imageUrl = "No Image";
  if (!remove && paymentProofBase64) {
    var rFolder = _getOrCreateSubfolder("Receipts");
    var blob = Utilities.newBlob(
      Utilities.base64Decode(paymentProofBase64.includes(",") ? paymentProofBase64.split(",")[1] : paymentProofBase64),
      mimeType || "image/jpeg",
      "Receipt_" + (customerName || "Customer") + "_" + Date.now()
    );
    var file = rFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    imageUrl = file.getUrl();
  } else if (!remove) {
    throw new Error("No image provided.");
  }

  _batchUpdateOrderColumn(orderId, /image|receipt|proof/i, 14, "Image URL", imageUrl);
  return { success: true, imageUrl: imageUrl };
}

function adminAddOrderDocument(orderId, customerName, fileName, label, fileBase64, mimeType) {
  if (!fileBase64) throw new Error("No document file provided.");
  var cleanOrderId = String(orderId || "").trim();
  var origName = String(fileName || "Document").trim() || "Document";
  var displayLabel = String(label || "").trim() || origName;
  var extMatch = origName.match(/(\.[a-zA-Z0-9]{1,8})$/);
  var ext = extMatch ? extMatch[1] : (mimeType === "application/pdf" ? ".pdf" : (mimeType === "image/png" ? ".png" : ".jpg"));
  var safeStem = displayLabel.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 48).trim() || "Doc";
  var driveFileName = cleanOrderId + "_" + safeStem + "_" + Date.now() + (safeStem.toLowerCase().endsWith(ext.toLowerCase()) ? "" : ext);

  var docsFolder = _getOrCreateSubfolder("Order_Documents");
  var base64Data = fileBase64.includes(",") ? fileBase64.split(",")[1] : fileBase64;
  var blob = Utilities.newBlob(Utilities.base64Decode(base64Data), mimeType || "application/octet-stream", driveFileName);
  var file = docsFolder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var newDoc = {
    id: file.getId(),
    name: displayLabel,
    fileName: origName,
    url: file.getUrl(),
    mimeType: mimeType || "application/octet-stream",
    uploadedAt: new Date().toISOString()
  };

  var updatedDocs = [];
  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("No orders found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var numRows = lastRow - 1;
    var ids = sheet.getRange(2, cols.idCol + 1, numRows, 1).getValues();
    var docsRange = sheet.getRange(2, cols.docsCol + 1, numRows, 1);
    var docsVals = docsRange.getValues();

    var found = false;
    var existingDocs = null;
    for (var i = 0; i < numRows; i++) {
      if (String(ids[i][0] || "").trim() === cleanOrderId) {
        if (existingDocs === null) {
          existingDocs = _parseOrderDocuments(docsVals[i][0]);
          existingDocs.push(newDoc);
        }
        docsVals[i][0] = JSON.stringify(existingDocs);
        found = true;
      }
    }
    if (!found) throw new Error("Order ID not found.");
    docsRange.setValues(docsVals);
    SpreadsheetApp.flush();
    updatedDocs = existingDocs || [newDoc];
  });

  return { success: true, added: newDoc, documents: updatedDocs };
}

function adminDeleteOrderDocument(orderId, docId) {
  var cleanOrderId = String(orderId || "").trim();
  var cleanDocId = String(docId || "").trim();
  if (!cleanDocId) throw new Error("Document ID is required.");

  var updatedDocs = [];
  _withScriptLock(function () {
    var sheetId = getOrdersSheetId();
    var ss = SpreadsheetApp.openById(sheetId);
    var sheet = ss.getSheetByName("Orders") || ss.getSheets()[0];
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("No orders found.");

    var headerRow = _ensureOrderSheetHeaders(sheet);
    var cols = _getOrderColMap(headerRow);
    var numRows = lastRow - 1;
    var ids = sheet.getRange(2, cols.idCol + 1, numRows, 1).getValues();
    var docsRange = sheet.getRange(2, cols.docsCol + 1, numRows, 1);
    var docsVals = docsRange.getValues();

    var found = false;
    var filtered = null;
    for (var i = 0; i < numRows; i++) {
      if (String(ids[i][0] || "").trim() === cleanOrderId) {
        if (filtered === null) {
          filtered = _parseOrderDocuments(docsVals[i][0]).filter(function (d) { return String(d.id) !== cleanDocId; });
        }
        docsVals[i][0] = filtered.length > 0 ? JSON.stringify(filtered) : "";
        found = true;
      }
    }
    if (!found) throw new Error("Order ID not found.");
    docsRange.setValues(docsVals);
    SpreadsheetApp.flush();
    updatedDocs = filtered || [];
  });

  try { DriveApp.getFileById(cleanDocId).setTrashed(true); } catch (e) {}
  return { success: true, documents: updatedDocs };
}

function getBakeSheetsFolderUrl() {
  var folder = _getOrCreateSubfolder("Bake_Sheets");
  return { folderUrl: folder.getUrl() };
}

function exportBakeSheet(itemStats) {
  var shop = getShopSettings(false);
  var folder = _getOrCreateSubfolder("Bake_Sheets");
  var tz = Session.getScriptTimeZone() || "Asia/Singapore";
  var timestamp = Utilities.formatDate(new Date(), tz, "yyyyMMdd_HHmmss");
  var fileName = (shop.shopName || "Alicia Ho Bakery") + " - Bake Sheet - " + timestamp;

  var ss = SpreadsheetApp.create(fileName);
  var sheet = ss.getSheets()[0];
  sheet.setName("Bake Sheet");
  DriveApp.getFileById(ss.getId()).moveTo(folder);

  var rows = [["Baked Item", "Unit Price ($)", "Qty to Bake", "Revenue ($)"]];
  var totalQty = 0;
  var totalRevenue = 0;

  (itemStats || []).forEach(function (item) {
    rows.push([item.name, Number(item.price || 0), Number(item.qty || 0), Number(item.revenue || 0)]);
    totalQty += Number(item.qty || 0);
    totalRevenue += Number(item.revenue || 0);
  });
  rows.push(["TOTAL", "", totalQty, totalRevenue]);

  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  sheet.getRange("A1:D1").setFontWeight("bold").setBackground("#F2E9DC");
  sheet.getRange(rows.length, 1, 1, 4).setFontWeight("bold");
  sheet.autoResizeColumns(1, 4);
  SpreadsheetApp.flush();

  return { sheetUrl: ss.getUrl(), folderUrl: folder.getUrl() };
}

// =========================================================
// EMAIL HELPERS
// =========================================================
function _sanitizeEmail(raw) {
  var s = String(raw || "").trim();
  if (!s || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return "";
  return s;
}

function _escapeEmailHtml(str) {
  return String(str === null || str === undefined ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function _getSenderEmailSafe() {
  try {
    var eff = Session.getEffectiveUser().getEmail();
    if (eff) return String(eff).trim();
  } catch (e) {}
  try {
    var act = Session.getActiveUser().getEmail();
    if (act) return String(act).trim();
  } catch (e) {}
  return "";
}

function _getEmailDiagnostics() {
  var senderEmail = _getSenderEmailSafe();
  try {
    var remaining = MailApp.getRemainingDailyQuota();
    return { authorized: true, remainingDailyQuota: remaining, senderEmail: senderEmail, error: null };
  } catch (e) {
    return { authorized: false, remainingDailyQuota: null, senderEmail: senderEmail, error: e && e.message ? e.message : String(e) };
  }
}

function _sendOrderEmail(email, orderId, customerName, cart, totalAmount, shop, emailType, meta) {
  emailType = emailType || "PROCESSING";
  meta = meta || {};
  var recipient = _sanitizeEmail(email);
  if (!recipient) return "Not Sent: Invalid or missing recipient email";

  try {
    var quota = MailApp.getRemainingDailyQuota();
    if (quota <= 0) return "Failed: Daily email quota exhausted.";

    var safeShopName = (shop && shop.shopName) ? String(shop.shopName).trim() : "Alicia Ho Bakery";
    var safeCustomer = String(customerName || "Valued Customer").trim() || "Valued Customer";
    var tz = Session.getScriptTimeZone() || "Asia/Singapore";
    var sentAtStr = Utilities.formatDate(new Date(), tz, "dd MMM yyyy, HH:mm") + " (SGT)";
    var formattedTotal = Number(totalAmount || 0).toFixed(2);
    var supportWa = (shop && shop.supportWhatsApp) ? String(shop.supportWhatsApp).trim() : "";
    var senderEmail = _getSenderEmailSafe();

    var titleText = "Order Received";
    var subjectText = "Order Confirmation " + orderId + " - " + safeShopName;
    var introPlain = (shop && shop.emailProcessing && String(shop.emailProcessing).trim())
      ? String(shop.emailProcessing).trim()
      : "Hi " + safeCustomer + ", thank you for ordering from " + safeShopName + "! We have received your order and payment screenshot.";

    if (emailType === "CONFIRMED") {
      titleText = "Payment Confirmed";
      subjectText = "Payment Confirmed " + orderId + " - " + safeShopName;
      introPlain = (shop && shop.emailConfirmed && String(shop.emailConfirmed).trim())
        ? String(shop.emailConfirmed).trim()
        : "Hi " + safeCustomer + ", your payment of $" + formattedTotal + " has been confirmed! We look forward to baking for you.";
    } else if (emailType === "UPDATE") {
      titleText = "Order Updated";
      subjectText = "Updated Order " + orderId + " - " + safeShopName;
      introPlain = "Hi " + safeCustomer + ", your order with " + safeShopName + " has been updated. Please review the summary below.";
    }

    var footerPlain = (shop && shop.emailFooter && String(shop.emailFooter).trim())
      ? String(shop.emailFooter).trim()
      : "Thank you for supporting " + safeShopName + "!";

    var itemsPlain = (cart || []).map(function (i) {
      var p = Number(i.price || 0);
      var q = Number(i.qty || 0);
      return "- " + i.name + " ($" + p.toFixed(2) + " x " + q + ") = $" + (p * q).toFixed(2);
    }).join("\n");

    var detailsLines = [];
    if (meta.fulfilmentMethod) detailsLines.push("Fulfilment: " + meta.fulfilmentMethod);
    if (meta.deliveryAddress) detailsLines.push("Delivery Address: " + meta.deliveryAddress);
    if (meta.preferredDate) detailsLines.push("Preferred Date: " + meta.preferredDate);
    if (meta.specialRequests) detailsLines.push("Special Requests: " + meta.specialRequests);

    var plainBody = [
      titleText + " - " + safeShopName,
      "Order Reference: " + orderId,
      "Date: " + sentAtStr,
      detailsLines.join("\n"),
      "",
      introPlain,
      "",
      "Order Summary:",
      itemsPlain,
      "----------------------------------------",
      "Total: $" + formattedTotal,
      "",
      footerPlain,
      supportWa ? ("Questions? WhatsApp us at " + supportWa) : ""
    ].filter(Boolean).join("\n");

    var itemRowsHtml = (cart || []).map(function (i) {
      var p = Number(i.price || 0);
      var q = Number(i.qty || 0);
      return "<tr>" +
        '<td style="padding:10px 8px;border-bottom:1px solid #ece4da;color:#2c1b12;font-size:14px;">' + _escapeEmailHtml(i.name) + "</td>" +
        '<td style="padding:10px 8px;border-bottom:1px solid #ece4da;color:#5c3a21;font-size:14px;text-align:right;">$' + p.toFixed(2) + "</td>" +
        '<td style="padding:10px 8px;border-bottom:1px solid #ece4da;color:#5c3a21;font-size:14px;text-align:center;">' + q + "</td>" +
        '<td style="padding:10px 8px;border-bottom:1px solid #ece4da;color:#2c1b12;font-size:14px;font-weight:600;text-align:right;">$' + (p * q).toFixed(2) + "</td>" +
        "</tr>";
    }).join("");

    var metaHtml = detailsLines.length > 0
      ? '<div style="margin:0 0 18px 0;padding:12px 14px;background-color:#faf6f0;border:1px solid #e7dccf;border-radius:8px;font-size:13px;color:#4b3629;">' +
        detailsLines.map(function (l) { return "<div>" + _escapeEmailHtml(l) + "</div>"; }).join("") +
        "</div>"
      : "";

    var accentColor = emailType === "CONFIRMED" ? "#059669" : "#9A5B2C";
    var htmlBody =
      '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>' + _escapeEmailHtml(subjectText) + "</title></head>" +
      '<body style="margin:0;padding:0;background-color:#faf6f0;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Arial,sans-serif;color:#2c1b12;">' +
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf6f0;padding:24px 12px;">' +
      '<tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e7dccf;border-radius:12px;overflow:hidden;">' +
      '<tr><td style="background-color:' + accentColor + ';padding:20px 24px;color:#ffffff;">' +
      '<div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.9;">' + _escapeEmailHtml(safeShopName) + "</div>" +
      '<h1 style="margin:6px 0 0 0;font-size:22px;font-weight:700;color:#ffffff;">' + _escapeEmailHtml(titleText) + "</h1>" +
      "</td></tr><tr><td style=\"padding:24px;\">" +
      '<p style="margin:0 0 4px 0;font-size:14px;"><strong>Order Reference:</strong> ' + _escapeEmailHtml(orderId) + "</p>" +
      '<p style="margin:0 0 16px 0;font-size:13px;color:#6b5b4e;"><strong>Date:</strong> ' + _escapeEmailHtml(sentAtStr) + "</p>" +
      metaHtml +
      '<p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;">' + _escapeEmailHtml(introPlain).replace(/\n/g, "<br>") + "</p>" +
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:20px;">' +
      '<thead><tr style="background-color:#faf6f0;">' +
      '<th style="padding:10px 8px;text-align:left;font-size:12px;text-transform:uppercase;color:#6b5b4e;border-bottom:1px solid #d9cbb8;">Baked Good</th>' +
      '<th style="padding:10px 8px;text-align:right;font-size:12px;text-transform:uppercase;color:#6b5b4e;border-bottom:1px solid #d9cbb8;">Price</th>' +
      '<th style="padding:10px 8px;text-align:center;font-size:12px;text-transform:uppercase;color:#6b5b4e;border-bottom:1px solid #d9cbb8;">Qty</th>' +
      '<th style="padding:10px 8px;text-align:right;font-size:12px;text-transform:uppercase;color:#6b5b4e;border-bottom:1px solid #d9cbb8;">Subtotal</th>' +
      "</tr></thead><tbody>" + itemRowsHtml + "</tbody>" +
      '<tfoot><tr><td colspan="3" style="padding:12px 8px;text-align:right;font-size:15px;font-weight:700;border-top:2px solid #d9cbb8;">Total</td>' +
      '<td style="padding:12px 8px;text-align:right;font-size:16px;font-weight:700;color:' + accentColor + ';border-top:2px solid #d9cbb8;">$' + formattedTotal + "</td></tr></tfoot></table>" +
      '<div style="padding-top:16px;border-top:1px solid #ece4da;font-size:13px;color:#5c4b3d;">' +
      '<p style="margin:0 0 8px 0;">' + _escapeEmailHtml(footerPlain).replace(/\n/g, "<br>") + "</p>" +
      (supportWa ? '<p style="margin:0;font-size:12px;color:#7a6859;">Need help? WhatsApp us at ' + _escapeEmailHtml(supportWa) + "</p>" : "") +
      "</div></td></tr></table></td></tr></table></body></html>";

    var mailOptions = {
      to: recipient,
      subject: subjectText,
      body: plainBody,
      htmlBody: htmlBody,
      name: safeShopName.replace(/[\r\n<>"]/g, "").slice(0, 64)
    };
    if (senderEmail) mailOptions.replyTo = senderEmail;

    MailApp.sendEmail(mailOptions);
    return "Sent";
  } catch (e) {
    return "Failed: " + (e && e.message ? e.message : String(e));
  }
}

function sendTestEmail(toEmail) {
  var recipient = _sanitizeEmail(toEmail);
  if (!recipient) throw new Error("Please enter a valid recipient email address.");
  var shop = getShopSettings(false);
  var status = _sendOrderEmail(
    recipient,
    "AHB-TEST01",
    "Bakery Test",
    [{ name: "Signature Basque Burnt Cheesecake", price: 38.00, qty: 1 }],
    38.00,
    shop,
    "CONFIRMED",
    { fulfilmentMethod: "Self-Collection" }
  );
  var diag = _getEmailDiagnostics();
  return {
    emailStatus: status,
    recipient: recipient,
    remainingDailyQuota: diag.remainingDailyQuota,
    senderEmail: diag.senderEmail
  };
}
