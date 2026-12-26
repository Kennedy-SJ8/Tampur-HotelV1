// SRP: Utilidades puras de formateo, sanitización XSS, audio y notificaciones Toast.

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

export function badgeEstadoEstadia(estadoEstadia) {
  const est = (estadoEstadia || 'PENDIENTE').toUpperCase();
  if (est === 'CHECKED_IN') return '<span class="badge-estadia in">✓ Alojado (Check-in)</span>';
  if (est === 'CHECKED_OUT') return '<span class="badge-estadia out">✔ Finalizado (Check-out)</span>';
  return '<span class="badge-estadia pend">⏳ Pendiente de Check-in</span>';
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
  const ico = tipo === 'ok' ? '✓' : tipo === 'err' ? '✕' : tipo === 'warn' ? '!' : 'i';
  toast.innerHTML = `<span class="toast-ico">${ico}</span><span class="toast-msg">${escapeHtml(mensaje)}</span>`;
  cont.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 300);
  }, duracion);
}
