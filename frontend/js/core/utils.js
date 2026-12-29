// SRP: Utilidades puras de formateo, sanitización XSS, íconos SVG profesionales, audio y Toast.

const SVG_BASE = 'class="ui-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const SVG_PATHS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM18 18h3v3h-3z"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 7h8M8 11h8M8 15h5"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  checkDouble: '<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  ban: '<circle cx="12" cy="12" r="9"/><line x1="5.6" y1="5.6" x2="18.4" y2="18.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/>',
  expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  ruler: '<path d="M21.3 8.7 8.7 21.3a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4L15.3 2.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4z"/><path d="m14.5 6.5 2 2M11.5 9.5l2 2M8.5 12.5l2 2"/>',
  sparkles: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  stairs: '<path d="M4 20h4v-4h4v-4h4V8h4"/>',
  elevator: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="m9 11 3-3 3 3M9 14l3 3 3-3"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  excel: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8M8 17h8M10 9H8"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  calendarPlus: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="13" x2="12" y2="19"/><line x1="9" y1="16" x2="15" y2="16"/>',
  logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  message: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'
};

export function svgIcon(name, extraClass = '') {
  const path = SVG_PATHS[name] || '';
  if (!path) return '';
  const cls = extraClass ? `ui-ico ${extraClass}` : 'ui-ico';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

export function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseFechaLocal(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const p = iso.split('-').map(Number);
  if (p.length !== 3 || p.some(isNaN)) return null;
  return new Date(p[0], p[1] - 1, p[2]);
}

export function formatearFechaHora(iso) {
  if (!iso) return '—';
  return String(iso).replace('T', ' ').slice(0, 16);
}

export function construirQrPayload(codigo, qrToken) {
  return `TAMPUR:V1:${codigo}:${qrToken || codigo}`;
}

export function construirUrlPase(qrToken) {
  const base = window.location.origin + window.location.pathname;
  return `${base}?pase=${encodeURIComponent(qrToken)}`;
}

export function badgeEstadoEstadia(estadoEstadia, estadoReserva = '') {
  const est = (estadoEstadia || 'PENDIENTE').toUpperCase();
  const resEst = (estadoReserva || '').toUpperCase();
  if (resEst === 'CANCELADA' || est === 'CANCELADA' || est === 'RECHAZADA') {
    return `<span class="badge-estadia canc">${svgIcon('ban')} Cancelada · Sin Check-in</span>`;
  }
  if (est === 'CHECKED_IN') {
    return `<span class="badge-estadia in">${svgIcon('checkCircle')} Alojado (Check-in)</span>`;
  }
  if (est === 'CHECKED_OUT') {
    return `<span class="badge-estadia out">${svgIcon('checkDouble')} Finalizado (Check-out)</span>`;
  }
  return `<span class="badge-estadia pend">${svgIcon('clock')} Pendiente de Check-in</span>`;
}

export function reproducirBeep(exito = true) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = exito ? 880 : 260;
    osc.type = exito ? 'sine' : 'sawtooth';
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (exito ? 0.18 : 0.32));
    osc.start();
    osc.stop(ctx.currentTime + (exito ? 0.19 : 0.34));
  } catch (e) {}
}

export function showToast(mensaje, tipo = 'info', duracion = 3600) {
  let cont = document.getElementById('toastContainer');
  if (!cont) {
    cont = document.createElement('div');
    cont.id = 'toastContainer';
    cont.className = 'toast-container';
    document.body.appendChild(cont);
  }
  const toast = document.createElement('div');
  toast.className = `toast-item toast-${tipo}`;
  const ico = tipo === 'ok' ? svgIcon('check') : tipo === 'err' ? svgIcon('x') : tipo === 'warn' ? svgIcon('alert') : svgIcon('info');
  toast.innerHTML = `<span class="toast-ico">${ico}</span><span class="toast-msg">${escapeHtml(mensaje)}</span>`;
  cont.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 300);
  }, duracion);
}

/**
 * Modal de confirmación visual reutilizable (reemplaza el confirm() nativo del navegador).
 * Devuelve Promise<boolean>.
 */
export function confirmarAccionModal({
  titulo = 'Confirmar acción',
  mensaje = '¿Desea continuar?',
  detalle = '',
  textoConfirmar = 'Confirmar',
  textoCancelar = 'Cancelar',
  variante = 'ok' // 'danger' | 'warn' | 'ok'
} = {}) {
  return new Promise(resolve => {
    document.getElementById('tampurConfirmOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'tampurConfirmOverlay';
    overlay.className = 'tampur-confirm-overlay';

    const icoName = variante === 'danger' ? 'trash' : variante === 'warn' ? 'alert' : 'checkCircle';
    const btnCls = variante === 'danger' ? 'tampur-cf-btn-danger' : variante === 'warn' ? 'tampur-cf-btn-warn' : 'tampur-cf-btn-ok';

    overlay.innerHTML = `
      <div class="tampur-confirm-card" role="dialog" aria-modal="true">
        <div class="tampur-cf-ico ${escapeHtml(variante)}">${svgIcon(icoName)}</div>
        <h3>${escapeHtml(titulo)}</h3>
        <p class="tampur-cf-msg">${escapeHtml(mensaje)}</p>
        ${detalle ? `<div class="tampur-cf-detail">${escapeHtml(detalle)}</div>` : ''}
        <div class="tampur-cf-actions">
          <button type="button" class="btn-sm btn-eliminar" id="tcfCancelar">${escapeHtml(textoCancelar)}</button>
          <button type="button" class="tampur-cf-btn ${btnCls}" id="tcfAceptar">${escapeHtml(textoConfirmar)}</button>
        </div>
      </div>`;

    let cerrado = false;
    const cerrar = valor => {
      if (cerrado) return;
      cerrado = true;
      document.removeEventListener('keydown', onKey);
      overlay.classList.remove('visible');
      setTimeout(() => overlay.remove(), 180);
      resolve(valor);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); cerrar(false); }
    };

    overlay.addEventListener('click', e => { if (e.target === overlay) cerrar(false); });
    overlay.querySelector('#tcfCancelar')?.addEventListener('click', () => cerrar(false));
    overlay.querySelector('#tcfAceptar')?.addEventListener('click', () => cerrar(true));
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('visible');
      overlay.querySelector('#tcfAceptar')?.focus();
    });
  });
}
