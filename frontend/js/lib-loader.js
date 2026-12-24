const loadedScripts = new Map();
const loadedStyles = new Set();

function loadCss(href) {
  if (loadedStyles.has(href)) return;
  loadedStyles.add(href);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

function loadScript(src) {
  if (loadedScripts.has(src)) return loadedScripts.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loadedScripts.delete(src);
      reject(new Error(`Failed to load library: ${src}`));
    };
    document.head.appendChild(s);
  });
  loadedScripts.set(src, p);
  return p;
}

export async function loadQRious() {
  if (typeof window.QRious !== 'undefined') return window.QRious;
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/qrious/4.0.2/qrious.min.js');
  return window.QRious;
}

export async function loadPanzoom() {
  if (typeof window.panzoom !== 'undefined') return window.panzoom;
  await loadScript('https://unpkg.com/panzoom@9.4.0/dist/panzoom.min.js');
  return window.panzoom;
}

export async function loadSortable() {
  if (typeof window.Sortable !== 'undefined') return window.Sortable;
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.2/Sortable.min.js');
  return window.Sortable;
}

export async function loadDOMPurify() {
  if (typeof window.DOMPurify !== 'undefined') return window.DOMPurify;
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js');
  } catch {
    return null;
  }
  return window.DOMPurify || null;
}

export async function loadQuill() {
  loadCss('https://cdn.quilljs.com/1.3.6/quill.snow.css');
  if (typeof window.Quill === 'undefined') {
    await loadScript('https://cdn.quilljs.com/1.3.6/quill.min.js');
  }
  return window.Quill;
}
