// SRP: Modal Legal de Producción (Términos, Privacidad Ley 29733, Cancelación, Cookies, Libro de Reclamaciones)
// y Gestor Granular de Consentimiento de Cookies (Aceptar todas / Solo esenciales / Personalizar).

import { showToast } from '../core/utils.js';
import { validarNombre, validarCorreo } from '../core/validators.js';

const COOKIE_KEY = 'tampur_cookie_consent_v2';

export function obtenerConsentimientoCookies() {
  try {
    const raw = localStorage.getItem(COOKIE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      esenciales: true,
      preferencias: Boolean(parsed.preferencias),
      rendimiento: Boolean(parsed.rendimiento),
      fecha: parsed.fecha || ''
    };
  } catch (e) {
    return null;
  }
}

export function tieneConsentimiento(categoria) {
  if (categoria === 'esenciales') return true;
  const c = obtenerConsentimientoCookies();
  // Antes de que el usuario decida, no bloqueamos funcionalidad básica; si rechazó explícitamente, respetamos su elección.
  if (!c) return true;
  return Boolean(c[categoria]);
}

function aplicarYGuardarConsentimiento({ preferencias, rendimiento }, mensajeToast) {
  const payload = {
    esenciales: true,
    preferencias: Boolean(preferencias),
    rendimiento: Boolean(rendimiento),
    fecha: new Date().toISOString()
  };
  try {
    localStorage.setItem(COOKIE_KEY, JSON.stringify(payload));
    if (!payload.rendimiento) {
      localStorage.removeItem('tampur_catalogo_cache_v1');
      localStorage.removeItem('tampur_tasas');
    }
    if (!payload.preferencias) {
      localStorage.removeItem('hotel_tema_v2');
      localStorage.removeItem('tampur_moneda');
      localStorage.removeItem('tampur_idioma');
    }
  } catch (e) {}

  const banner = document.getElementById('cookieBanner');
  banner?.classList.remove('visible');
  const panel = document.getElementById('cookiePrefsPanel');
  const actMain = document.getElementById('cookieActionsMain');
  const actCustom = document.getElementById('cookieActionsCustom');
  if (panel) panel.style.display = 'none';
  if (actMain) actMain.style.display = 'grid';
  if (actCustom) actCustom.style.display = 'none';

  if (mensajeToast) showToast(mensajeToast, 'ok', 2800);
}

export function aceptarTodasCookies() {
  aplicarYGuardarConsentimiento(
    { preferencias: true, rendimiento: true },
    'Preferencias guardadas: todas las cookies aceptadas.'
  );
}

export function rechazarCookiesOpcionales() {
  aplicarYGuardarConsentimiento(
    { preferencias: false, rendimiento: false },
    'Preferencias guardadas: solo almacenamiento esencial activo.'
  );
}

export function togglePersonalizarCookies() {
  const panel = document.getElementById('cookiePrefsPanel');
  const actMain = document.getElementById('cookieActionsMain');
  const actCustom = document.getElementById('cookieActionsCustom');
  if (!panel) return;
  const abrir = panel.style.display === 'none';
  panel.style.display = abrir ? 'flex' : 'none';
  if (actMain) actMain.style.display = abrir ? 'none' : 'grid';
  if (actCustom) actCustom.style.display = abrir ? 'grid' : 'none';
}

export function guardarPreferenciasCookies() {
  const pref = Boolean(document.getElementById('ckPref')?.checked);
  const perf = Boolean(document.getElementById('ckPerf')?.checked);
  aplicarYGuardarConsentimiento(
    { preferencias: pref, rendimiento: perf },
    'Tus preferencias de privacidad han sido guardadas.'
  );
}

export function abrirConfigCookies() {
  const banner = document.getElementById('cookieBanner');
  if (!banner) return;
  const actual = obtenerConsentimientoCookies() || { preferencias: true, rendimiento: true };
  const ckPref = document.getElementById('ckPref');
  const ckPerf = document.getElementById('ckPerf');
  if (ckPref) ckPref.checked = actual.preferencias;
  if (ckPerf) ckPerf.checked = actual.rendimiento;

  const panel = document.getElementById('cookiePrefsPanel');
  const actMain = document.getElementById('cookieActionsMain');
  const actCustom = document.getElementById('cookieActionsCustom');
  if (panel) panel.style.display = 'flex';
  if (actMain) actMain.style.display = 'none';
  if (actCustom) actCustom.style.display = 'grid';
  banner.classList.add('visible');
}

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

export function initLegalListeners() {
  try {
    if (!obtenerConsentimientoCookies()) {
      setTimeout(() => document.getElementById('cookieBanner')?.classList.add('visible'), 1000);
    }
  } catch (e) {}
}
