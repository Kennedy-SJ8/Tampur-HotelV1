// SRP: Generación de Pase Digital QR (SVG en pantalla, PNG de alta resolución en Canvas y compartir).

import { construirQrPayload, construirUrlPase, showToast } from '../core/utils.js';

export function renderQrSvg(containerEl, payload, cellSize = 5) {
  if (!containerEl) return;
  if (typeof window.qrcode === 'undefined') {
    containerEl.innerHTML = '<p style="font-size:.82rem;color:#888">QR no disponible</p>';
    return;
  }
  const qr = window.qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  containerEl.innerHTML = qr.createSvgTag({ cellSize, margin: 2 });
}

export function descargarPaseQrPng(pase) {
  if (!pase || typeof window.qrcode === 'undefined') {
    showToast('No se pudo generar la imagen PNG del QR.', 'err');
    return;
  }
  const payload = pase.qrPayload || construirQrPayload(pase.codigo, pase.qrToken);
  const qr = window.qrcode(0, 'M');
  qr.addData(payload);
  qr.make();

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#092c20';
  ctx.fillRect(0, 0, canvas.width, 180);
  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PASE DIGITAL · CHECK-IN / CHECK-OUT QR', 360, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText('Hotel Támpur', 360, 118);
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '18px sans-serif';
  ctx.fillText('Magnolias 197 · San Mateo, Huarochirí · 3,200 msnm', 360, 152);

  const modules = qr.getModuleCount();
  const qrSize = 360;
  const cell = Math.floor(qrSize / modules);
  const realSize = cell * modules;
  const startX = Math.floor((canvas.width - realSize) / 2);
  const startY = 225;

  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 3;
  ctx.strokeRect(startX - 18, startY - 18, realSize + 36, realSize + 36);

  ctx.fillStyle = '#092c20';
  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect(startX + c * cell, startY + r * cell, cell, cell);
      }
    }
  }

  ctx.fillStyle = '#059669';
  ctx.font = 'bold 38px sans-serif';
  ctx.fillText(pase.codigo || '---', 360, startY + realSize + 70);

  ctx.fillStyle = '#0b1914';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText((pase.nombre || 'Huésped').slice(0, 40), 360, startY + realSize + 112);

  ctx.fillStyle = '#55665e';
  ctx.font = '20px sans-serif';
  const habTxt = `${pase.tipoHabitacion || ''} ${pase.numeroHabitacion ? '(Hab. ' + pase.numeroHabitacion + ')' : ''}`.trim();
  ctx.fillText(habTxt, 360, startY + realSize + 148);
  ctx.fillText(`Llegada: ${pase.fechaEntrada || '—'}  ·  Salida: ${pase.fechaSalida || '—'}`, 360, startY + realSize + 184);

  ctx.fillStyle = '#092c20';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('Check-in: 1:00 p.m.  ·  Check-out: 12:00 p.m.  ·  WhatsApp: 943 370 504', 360, 910);

  const link = document.createElement('a');
  link.download = `PaseQR-HotelTampur-${pase.codigo || 'reserva'}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('Pase QR descargado en PNG.', 'ok');
}

export function copiarEnlacePase(pase) {
  if (!pase || !pase.qrToken) return;
  const url = construirUrlPase(pase.qrToken);
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url)
      .then(() => showToast('Enlace de Pase QR copiado.', 'ok'))
      .catch(() => prompt('Copie su enlace:', url));
  } else {
    prompt('Copie su enlace:', url);
  }
}

export function compartirPaseWhatsapp(pase) {
  if (!pase) return;
  const tel = (pase.telefono || '').replace(/\D/g, '');
  const urlPase = pase.qrToken ? construirUrlPase(pase.qrToken) : window.location.origin;
  const msg = `Hola ${pase.nombre}, aquí tienes tu Pase Digital QR de Hotel Támpur para tu Check-in y Check-out (Código: ${pase.codigo}): ${urlPase}`;
  const destino = tel ? (tel.startsWith('51') ? tel : '51' + tel) : '';
  window.open(`https://wa.me/${destino}?text=${encodeURIComponent(msg)}`, '_blank');
}
