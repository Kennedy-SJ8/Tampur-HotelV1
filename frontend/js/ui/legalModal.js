// SRP: Modal Legal de Producción (Términos, Privacidad Ley 29733, Cancelación, Cookies, Libro de Reclamaciones)
// y banner discreto de aviso de cookies.

import { showToast } from '../core/utils.js';
import { validarNombre, validarCorreo } from '../core/validators.js';

const COOKIE_KEY = 'tampur_cookies_ok_v1';

export function abrirLegal(tab = 'terminos') {
  const m = document.getElementById('modalLegal');
  if (!m) return;
  cambiarTabLegal(tab);
  m.classList.add('abierto');
}

export function cerrarLegal() {
  document.getElementById('modalLegal')?.classList.remove('abierto');
}

export function cambiarTabLegal(tab) {
  document.querySelectorAll('#modalLegal .legal-tab').forEach(b => {
    b.classList.toggle('activo', b.dataset.legalTab === tab);
  });
  document.querySelectorAll('#modalLegal .legal-pane').forEach(p => {
    p.style.display = p.dataset.legalPane === tab ? 'block' : 'none';
  });
}

export function enviarReclamoVirtual() {
  const tipo = document.getElementById('lrTipo')?.value || 'Reclamo';
  const nombre = (document.getElementById('lrNombre')?.value || '').trim();
  const doc = (document.getElementById('lrDoc')?.value || '').trim();
  const correo = (document.getElementById('lrCorreo')?.value || '').trim();
  const detalle = (document.getElementById('lrDetalle')?.value || '').trim();
  const errEl = document.getElementById('lrError');

  const setLrErr = msg => {
    if (!errEl) return;
    errEl.textContent = msg || '';
    errEl.classList.toggle('visible', Boolean(msg));
  };

  const rn = validarNombre(nombre, 'DNI');
  if (!rn.ok) { setLrErr(rn.error); return; }
  if (doc.length < 6) { setLrErr('Ingrese su documento de identidad válido (DNI, CE o Pasaporte).'); return; }
  const rc = validarCorreo(correo);
  if (!rc.ok) { setLrErr(rc.error); return; }
  if (detalle.length < 15) { setLrErr('Describa su reclamo o queja con al menos 15 caracteres.'); return; }

  setLrErr('');
  const anio = new Date().getFullYear();
  const folio = `LR-${anio}-${Math.floor(1000 + Math.random() * 9000)}`;
  const msg = [
    `*LIBRO DE RECLAMACIONES VIRTUAL · ${folio}*`,
    `Tipo: ${tipo}`,
    `Consumidor: ${nombre}`,
    `Documento: ${doc}`,
    `Correo: ${correo}`,
    `Detalle: ${detalle}`
  ].join('\n');

  window.open('https://wa.me/51943370504?text=' + encodeURIComponent(msg), '_blank');
  showToast(`Hoja de reclamación ${folio} generada. Envíela por el canal oficial abierto.`, 'ok', 5000);

  ['lrNombre', 'lrDoc', 'lrCorreo', 'lrDetalle'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

export function aceptarCookiesBanner() {
  try { localStorage.setItem(COOKIE_KEY, '1'); } catch (e) {}
  document.getElementById('cookieBanner')?.classList.remove('visible');
}

export function initLegalListeners() {
  try {
    if (!localStorage.getItem(COOKIE_KEY)) {
      setTimeout(() => document.getElementById('cookieBanner')?.classList.add('visible'), 1200);
    }
  } catch (e) {}
}
