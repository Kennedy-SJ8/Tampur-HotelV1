// Punto de entrada modular ES2022 (Orquestador limpio — DIP / SRP).

import {
  TARIFAS,
  habitacionesActuales,
  cargarTarifasLocales,
  sincronizarHabitacionesDesdeServidor,
  cargarTasasCambio,
  setMonedaActual,
  formatearPrecio,
  getPistaMoneda,
  suscribirCatalogo
} from './services/hotelCatalog.js';
import { createFloorPlanController } from './ui/floorPlanView.js';
import {
  abrirReserva,
  cerrarModal,
  consultarDecolectaReserva,
  confirmarReserva,
  mostrarNombreArchivo,
  copiarNumeroBilletera,
  descargarPaseActualPng,
  copiarEnlacePaseActual,
  abrirConsultaPase,
  cerrarModalPase,
  consultarMiPaseQr,
  descargarPaseVisorPng,
  copiarEnlacePaseVisor,
  enviarPaseWhatsapp,
  verificarParametroPaseUrl,
  refrescarTotal,
  initBookingModalListeners
} from './ui/bookingModal.js';
import {
  abrirAdmin,
  cerrarAdmin,
  toggleAdminPw,
  loginAdmin,
  abrirRecuperacionClave,
  volverAlLogin,
  solicitarCodigoRecuperacion,
  confirmarNuevaClave,
  salirAdmin,
  cambiarTab,
  renderAdminPanel,
  cerrarModalVoucher,
  cerrarLightboxVoucher,
  zoomLightbox,
  resetLightbox,
  rotarLightbox,
  cerrarModalExtender,
  confirmarExtensionModal,
  cerrarModalReservaManual,
  buscarDocReservaManual,
  confirmarReservaManual,
  initAdminListeners
} from './ui/adminDashboard.js';
import {
  abrirLegal,
  cerrarLegal,
  cambiarTabLegal,
  enviarReclamoVirtual,
  aceptarTodasCookies,
  rechazarCookiesOpcionales,
  togglePersonalizarCookies,
  guardarPreferenciasCookies,
  abrirConfigCookies,
  initLegalListeners
} from './ui/legalModal.js';
import { showToast } from './core/utils.js';
import { validarNombre, validarCorreo } from './core/validators.js';

// Exponer handlers requeridos por los atributos inline en index.html y por i18n.js
Object.assign(window, {
  abrirReserva,
  cerrarModal,
  consultarDecolectaReserva,
  confirmarReserva,
  mostrarNombreArchivo,
  copiarNumeroBilletera,
  descargarPaseActualPng,
  copiarEnlacePaseActual,
  abrirConsultaPase,
  cerrarModalPase,
  consultarMiPaseQr,
  descargarPaseVisorPng,
  copiarEnlacePaseVisor,
  enviarPaseWhatsapp,
  abrirAdmin,
  cerrarAdmin,
  toggleAdminPw,
  loginAdmin,
  abrirRecuperacionClave,
  volverAlLogin,
  solicitarCodigoRecuperacion,
  confirmarNuevaClave,
  salirAdmin,
  cambiarTab,
  renderAdminPanel,
  cerrarModalVoucher,
  cerrarLightboxVoucher,
  zoomLightbox,
  resetLightbox,
  rotarLightbox,
  cerrarModalExtender,
  confirmarExtensionModal,
  cerrarModalReservaManual,
  buscarDocReservaManual,
  confirmarReservaManual,
  abrirLegal,
  cerrarLegal,
  cambiarTabLegal,
  enviarReclamoVirtual,
  aceptarTodasCookies,
  rechazarCookiesOpcionales,
  togglePersonalizarCookies,
  guardarPreferenciasCookies,
  abrirConfigCookies
});

// Navbar & Scroll reveal (con drawer móvil opaco + backdrop sin superposición)
const header = document.getElementById('header');
const navEl = document.getElementById('nav');
const navBackdrop = document.getElementById('navBackdrop');
function setNavAbierto(abrir) {
  header?.classList.toggle('nav-open', abrir);
  navEl?.classList.toggle('abierto', abrir);
  navBackdrop?.classList.toggle('abierto', abrir);
  document.body.style.overflow = abrir ? 'hidden' : '';
}
window.addEventListener('scroll', () => header && header.classList.toggle('scrolled', window.scrollY > 40));
document.getElementById('hamburguesa')?.addEventListener('click', () => setNavAbierto(!navEl?.classList.contains('abierto')));
document.getElementById('btnCerrarNav')?.addEventListener('click', () => setNavAbierto(false));
navBackdrop?.addEventListener('click', () => setNavAbierto(false));
document.querySelectorAll('#nav a').forEach(a =>
  a.addEventListener('click', () => setNavAbierto(false))
);

const obs = new IntersectionObserver(
  es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); } }),
  { threshold: 0.12 }
);
document.querySelectorAll('.revelar').forEach(el => obs.observe(el));

// Buscador Hero con validación clara de fechas
function mostrarErrorBuscador(msg, camposInvalidos = []) {
  const errEl = document.getElementById('errBuscador');
  ['campoEntrada', 'campoSalida'].forEach(id => {
    document.getElementById(id)?.classList.toggle('campo-invalido', camposInvalidos.includes(id));
  });
  if (errEl) {
    errEl.textContent = msg || '';
    errEl.classList.toggle('visible', Boolean(msg));
  }
}

['entrada', 'salida'].forEach(id => {
  document.getElementById(id)?.addEventListener('change', () => mostrarErrorBuscador('', []));
});

document.getElementById('buscador')?.addEventListener('submit', e => {
  e.preventDefault();
  const en = document.getElementById('entrada').value;
  const sa = document.getElementById('salida').value;
  const huespedes = document.getElementById('huespedes').value;

  if (!en && !sa) {
    mostrarErrorBuscador('Seleccione la fecha de llegada y de salida para consultar disponibilidad.', ['campoEntrada', 'campoSalida']);
    return;
  }
  if (!en) {
    mostrarErrorBuscador('Seleccione la fecha de llegada.', ['campoEntrada']);
    return;
  }
  if (!sa) {
    mostrarErrorBuscador('Seleccione la fecha de salida.', ['campoSalida']);
    return;
  }
  if (sa <= en) {
    mostrarErrorBuscador('La fecha de salida debe ser posterior a la fecha de llegada.', ['campoSalida']);
    return;
  }

  mostrarErrorBuscador('', []);
  document.getElementById('pisos')?.scrollIntoView({ behavior: 'smooth' }) || document.getElementById('habitaciones')?.scrollIntoView({ behavior: 'smooth' });

  const rE = document.getElementById('rEntrada');
  const rS = document.getElementById('rSalida');
  if (en) { if (rE._flatpickr) rE._flatpickr.setDate(en); else rE.value = en; }
  if (sa) { if (rS._flatpickr) rS._flatpickr.setDate(sa); else rS.value = sa; }
  const selH = document.getElementById('rHuespedes');
  if (selH) selH.value = huespedes;
  showToast('Fechas aplicadas. Elija su habitación preferida en el plano.', 'ok', 2800);
});

document.getElementById('huespedes')?.addEventListener('change', function () {
  const max = parseInt(this.value, 10) || 1;
  document.querySelectorAll('[onclick*="simple"]').forEach(btn => {
    const cardSimple = btn.closest('.tarjeta') || btn;
    if (max >= 2) {
      cardSimple.style.opacity = '.42';
      cardSimple.style.pointerEvents = 'none';
      cardSimple.style.position = 'relative';
      let badge = cardSimple.querySelector('.badge-no-disponible');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'badge-no-disponible';
        badge.textContent = window.idiomaActual === 'EN' ? 'Max 1 guest' : 'Máx 1 huésped';
        badge.style.cssText = 'position:absolute;top:16px;right:16px;background:rgba(10,13,12,.88);border:1px solid rgba(255,255,255,.18);color:#fff;padding:6px 14px;border-radius:999px;font-size:.74rem;letter-spacing:1px;text-transform:uppercase;font-weight:600;white-space:nowrap;z-index:5;backdrop-filter:blur(8px)';
        cardSimple.appendChild(badge);
      }
    } else {
      cardSimple.style.opacity = '1';
      cardSimple.style.pointerEvents = 'auto';
      cardSimple.querySelector('.badge-no-disponible')?.remove();
    }
  });
});

// Formulario consulta WhatsApp con validación inline completa
function setConsultaErr(inputId, errId, msg, ok) {
  const inp = document.getElementById(inputId);
  const err = document.getElementById(errId);
  if (err) err.textContent = msg || '';
  if (inp) {
    inp.classList.remove('input-ok', 'input-err');
    if (msg && !ok) inp.classList.add('input-err');
    else if (!msg && ok) inp.classList.add('input-ok');
  }
}

function validarConsultaForm() {
  const n = (document.getElementById('cNombre')?.value || '').trim();
  const c = (document.getElementById('cCorreo')?.value || '').trim();
  const m = (document.getElementById('cMensaje')?.value || '').trim();
  let ok = true;

  const rNom = validarNombre(n, 'DNI');
  if (!rNom.ok) { setConsultaErr('cNombre', 'errCNombre', rNom.error); ok = false; }
  else setConsultaErr('cNombre', 'errCNombre', '', true);

  const rCor = validarCorreo(c);
  if (!rCor.ok) { setConsultaErr('cCorreo', 'errCCorreo', rCor.error); ok = false; }
  else setConsultaErr('cCorreo', 'errCCorreo', '', true);

  if (!m) { setConsultaErr('cMensaje', 'errCMensaje', 'Escriba brevemente su consulta (fechas, habitación o pregunta).'); ok = false; }
  else if (m.length < 5) { setConsultaErr('cMensaje', 'errCMensaje', `Su mensaje es muy corto (faltan ${5 - m.length} caracteres).`); ok = false; }
  else setConsultaErr('cMensaje', 'errCMensaje', '', true);

  return { ok, n, c, m };
}

['cNombre', 'cCorreo', 'cMensaje'].forEach(id => {
  document.getElementById(id)?.addEventListener('blur', () => {
    const val = document.getElementById(id).value.trim();
    if (val) validarConsultaForm();
  });
});

document.getElementById('formConsulta')?.addEventListener('submit', e => {
  e.preventDefault();
  const { ok, n, c, m } = validarConsultaForm();
  if (!ok) {
    showToast('Complete los campos marcados en rojo para enviar su consulta.', 'warn', 3200);
    return;
  }
  const msg = 'Hola, soy ' + encodeURIComponent(n) + ' (' + encodeURIComponent(c) + '). ' + encodeURIComponent(m);
  window.open('https://wa.me/51943370504?text=' + msg, '_blank');
  showToast('Abriendo WhatsApp con su consulta...', 'ok', 2800);
});

// Tecla Escape global
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('voucherLightbox')?.classList.contains('abierto')) cerrarLightboxVoucher();
  else if (document.getElementById('modalLegal')?.classList.contains('abierto')) cerrarLegal();
  else if (document.getElementById('modalExtenderEstadia')?.classList.contains('abierto')) cerrarModalExtender();
  else if (document.getElementById('modalReservaManual')?.classList.contains('abierto')) cerrarModalReservaManual();
  else if (document.getElementById('modalVoucherAdmin')?.classList.contains('abierto')) cerrarModalVoucher();
  else if (document.getElementById('modalPaseQr')?.classList.contains('abierto')) cerrarModalPase();
  else if (navEl?.classList.contains('abierto')) setNavAbierto(false);
  else if (document.getElementById('adminDash')?.classList.contains('abierto')) salirAdmin();
  else if (document.getElementById('adminLogin')?.classList.contains('abierto')) cerrarAdmin();
  else if (document.getElementById('modalReserva')?.classList.contains('abierto')) cerrarModal();
});

// Pintado reactivo de precios en carrusel + plano público
const publicFloorPlan = createFloorPlanController({
  containerId: 'publicFloorPlanRoot',
  mode: 'public',
  onSelectRoom: room => {
    const key = (room.tipo || 'Simple').toLowerCase();
    abrirReserva(`Habitación ${room.tipo}`, key, room);
  }
});

function pintarPreciosYPlano() {
  const b = document.querySelectorAll('.tarjeta .precio b');
  const precios = [TARIFAS.simple, TARIFAS.matrimonial, TARIFAS.queen, TARIFAS.king];
  b.forEach((el, i) => {
    const p = precios[i % precios.length];
    if (p != null) el.textContent = formatearPrecio(p);
  });
  const hint = document.getElementById('tasaHint');
  if (hint) hint.textContent = getPistaMoneda();
  refrescarTotal();
  publicFloorPlan.setData(habitacionesActuales, true);
}

suscribirCatalogo(pintarPreciosYPlano);

// Selector de moneda
const selMoneda = document.getElementById('selMoneda');
if (selMoneda) {
  const guardada = localStorage.getItem('tampur_moneda');
  if (guardada) { selMoneda.value = guardada; setMonedaActual(guardada); }
  selMoneda.addEventListener('change', () => setMonedaActual(selMoneda.value));
}

// Contadores animados
const contadores = document.querySelectorAll('[data-contar]');
if (contadores.length) {
  const io = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target;
      const objetivo = parseFloat(el.dataset.contar) || 0;
      const dur = 1300;
      const inicio = performance.now();
      const tick = ahora => {
        const p = Math.min((ahora - inicio) / dur, 1);
        const suave = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(objetivo * suave).toLocaleString('es-PE');
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      io.unobserve(el);
    });
  }, { threshold: 0.5 });
  contadores.forEach(el => io.observe(el));
}

// Bootstrap
initBookingModalListeners();
initAdminListeners();
initLegalListeners();
cargarTarifasLocales();
pintarPreciosYPlano();
sincronizarHabitacionesDesdeServidor();
cargarTasasCambio();
verificarParametroPaseUrl();
