import { loadQRious } from './lib-loader.js';
import { customAlert } from './ui.js';

export function generatePayNowString(proxyValue, amount, ref) {
  const tlv = (tag, val) => {
    const v = String(val);
    const l = v.length.toString().padStart(2, '0');
    return `${tag}${l}${v}`;
  };

  let proxyType = '0';
  let formattedProxy = (proxyValue || '').trim();
  if (formattedProxy.length === 8 && /^\d+$/.test(formattedProxy)) {
    formattedProxy = '+65' + formattedProxy;
  } else if (formattedProxy.length >= 9 && !formattedProxy.startsWith('+')) {
    proxyType = '2'; // UEN
  }

  let payload = tlv('00', '01') + tlv('01', '12');
  const accInfo = tlv('00', 'SG.PAYNOW') + tlv('01', proxyType) + tlv('02', formattedProxy) + tlv('03', '1');
  payload += tlv('26', accInfo) + tlv('52', '0000') + tlv('53', '702');

  if (amount && parseFloat(amount) > 0) {
    payload += tlv('54', parseFloat(amount).toFixed(2));
  }

  payload += tlv('58', 'SG') + tlv('59', 'NA') + tlv('60', 'Singapore');
  if (ref) payload += tlv('62', tlv('01', ref));
  payload += '6304';

  let crc = 0xFFFF;
  for (let i = 0; i < payload.length; i++) {
    crc ^= (payload.charCodeAt(i) << 8);
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      else crc = (crc << 1) & 0xFFFF;
    }
  }
  crc = (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
  return payload + crc;
}

export async function renderQR(phone, amount, ref) {
  if (!phone) return;
  const QRious = await loadQRious();
  const canvas = document.getElementById('qrCanvas');
  if (!canvas) return;
  const str = generatePayNowString(phone, amount, ref);
  new QRious({
    element: canvas,
    value: str,
    size: 288,
    level: 'M'
  });
}

export async function downloadQRCode(orderId, amount, paynowNumber) {
  const sourceCanvas = document.getElementById('qrCanvas');
  if (!sourceCanvas || !paynowNumber) {
    customAlert('PayNow QR code is not available to download yet.');
    return;
  }

  const QRious = await loadQRious();
  const qrSize = 320;
  const padding = 40;
  const footerHeight = 84;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = qrSize + padding * 2;
  exportCanvas.height = qrSize + padding * 2 + footerHeight;
  const ctx = exportCanvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

  const tempCanvas = document.createElement('canvas');
  new QRious({
    element: tempCanvas,
    value: generatePayNowString(paynowNumber, amount, orderId),
    size: qrSize,
    level: 'M'
  });

  ctx.drawImage(tempCanvas, padding, padding, qrSize, qrSize);

  const maxWidth = exportCanvas.width - 32;
  const formattedAmount = amount && !isNaN(parseFloat(amount)) ? parseFloat(amount).toFixed(2) : amount;

  ctx.fillStyle = '#6B21A8';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`PayNow: $${formattedAmount}`, exportCanvas.width / 2, qrSize + padding * 2 + 4, maxWidth);

  ctx.fillStyle = '#374151';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`To: ${paynowNumber}`, exportCanvas.width / 2, qrSize + padding * 2 + 30, maxWidth);
  ctx.fillText(`Ref: ${orderId}`, exportCanvas.width / 2, qrSize + padding * 2 + 52, maxWidth);

  const safeOrderId = String(orderId || 'order').replace(/[^a-zA-Z0-9_-]/g, '_');
  const link = document.createElement('a');
  link.download = `HomebodyBakery_PayNow_${safeOrderId}.png`;
  link.href = exportCanvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
