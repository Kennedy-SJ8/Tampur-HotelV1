// SRP: Panel Administrativo (Auth, Monitoreo de Reservas, Plano 4 Pisos, Calendario Dinámico 20 Hab, Limpieza, Caja, Tarifas).

import { API_RESERVAS, API_BACKOFFICE, fetchAdmin, fetchWithTimeout, getAdminToken, getAdminRefreshToken, getAdminProfile, setAdminSession, setOnUnauthorized } from '../core/apiClient.js';
import { escapeHtml, formatearFechaHora, construirQrPayload, badgeEstadoEstadia, showToast, svgIcon, confirmarAccionModal } from '../core/utils.js';
import { validarDocumento, validarNombre, validarTelefono, validarCorreo, validarRangoFechas, validarNumeroOperacion } from '../core/validators.js';
import { consultarDecolectaApi } from '../services/decolectaService.js';
import { TARIFAS, habitacionesActuales, getHabitacionesLocalAdmin, setHabitacionesLocalAdmin, cargarTarifasLocales, sincronizarHabitacionesDesdeServidor } from '../services/hotelCatalog.js';
import { createFloorPlanController } from './floorPlanView.js';
import { renderQrScanner, detenerCamaraQr } from './qrScannerView.js';
import { renderDashboardEjecutivo, renderSeguridadAdmin } from './adminSecurityView.js';
import { mostrarPaseEnVisor, cerrarModalPase } from './bookingModal.js';
import { exportarReporteExcelProfesional } from '../services/excelReportService.js';

let reservasCacheAdmin = [];
let adminFloorController = null;
let calAnio, calMes, calCache = null, calCacheKey = '', calOpen = null, calPisoFiltro = 0;
let vlbZoom = 1, vlbRot = 0;
let extReservaActual = null;
let rmDocVerificado = false;
const operacionesEnCurso = new Set();
const MESES_CAL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS_CAL = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function tSafe(k) { return typeof window.t === 'function' ? window.t(k) : k; }
function getReservasLocal() { return JSON.parse(localStorage.getItem('tampur_reservas') || '[]'); }
function setReservasLocal(r) { localStorage.setItem('tampur_reservas', JSON.stringify(r)); }

export function showAdminError(msg) {
  const el = document.getElementById('aError');
  if (el) { el.textContent = msg; el.classList.add('visible'); }
}
function hideAdminError() { document.getElementById('aError')?.classList.remove('visible'); }

export function abrirAdmin() {
  volverAlLogin();
  if (getAdminToken()) entrarDash();
  else document.getElementById('adminLogin')?.classList.add('abierto');
}

export function cerrarAdmin() {
  detenerCamaraQr();
  cerrarModalVoucher();
  cerrarLightboxVoucher();
  cerrarModalExtender();
  cerrarModalReservaManual();
  cerrarModalPase();
  volverAlLogin();
  document.getElementById('adminLogin')?.classList.remove('abierto');
  document.getElementById('adminDash')?.classList.remove('abierto');
}

function showResetError(msg) {
  const el = document.getElementById('recError');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('visible', Boolean(msg));
}

export function abrirRecuperacionClave() {
  hideAdminError();
  showResetError('');
  const loginV = document.getElementById('adminLoginView');
  const resetV = document.getElementById('adminResetView');
  const step1 = document.getElementById('resetStep1');
  const step2 = document.getElementById('resetStep2');
  if (loginV) loginV.style.display = 'none';
  if (resetV) resetV.style.display = 'block';
  if (step1) step1.style.display = 'block';
  if (step2) step2.style.display = 'none';
  const usrActual = document.getElementById('aUsuario')?.value.trim() || '';
  const inpId = document.getElementById('recIdentificador');
  if (inpId && usrActual && !inpId.value) inpId.value = usrActual;
  inpId?.focus();
}

export function volverAlLogin() {
  showResetError('');
  const loginV = document.getElementById('adminLoginView');
  const resetV = document.getElementById('adminResetView');
  if (loginV) loginV.style.display = 'block';
  if (resetV) resetV.style.display = 'none';
}

export async function solicitarCodigoRecuperacion() {
  const identificador = (document.getElementById('recIdentificador')?.value || '').trim();
  const btn = document.getElementById('btnSolicitarReset');
  showResetError('');
  if (!identificador) {
    showResetError('Ingrese su usuario o correo electrónico registrado.');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Enviando código...'; }
  try {
    const res = await fetchWithTimeout(API_BACKOFFICE + '/api/admin/recuperar-clave/solicitar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identificador })
    }, 20000);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showResetError(data.error || 'No se pudo enviar el código de recuperación.');
      return;
    }
    const infoEl = document.getElementById('recInfo');
    if (infoEl) infoEl.textContent = data.mensaje || 'Enviamos un código de 6 dígitos a su correo registrado.';
    document.getElementById('resetStep1').style.display = 'none';
    document.getElementById('resetStep2').style.display = 'block';
    document.getElementById('recCodigo')?.focus();
    showToast('Código de recuperación enviado a su correo.', 'ok', 4000);
  } catch (e) {
    showResetError('No se pudo conectar con el servidor.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Enviar código al correo'; }
  }
}

export async function confirmarNuevaClave() {
  const identificador = (document.getElementById('recIdentificador')?.value || '').trim();
  const codigo = (document.getElementById('recCodigo')?.value || '').trim();
  const nuevaClave = document.getElementById('recClaveNueva')?.value || '';
  const confirmClave = document.getElementById('recClaveConfirm')?.value || '';
  const btn = document.getElementById('btnConfirmarReset');
  showResetError('');

  if (!/^\d{6}$/.test(codigo)) {
    showResetError('Ingrese el código numérico de 6 dígitos enviado a su correo.');
    return;
  }
  if (nuevaClave.length < 8) {
    showResetError('La nueva contraseña debe tener al menos 8 caracteres.');
    return;
  }
  if (nuevaClave !== confirmClave) {
    showResetError('Las contraseñas no coinciden. Verifíquelas e intente nuevamente.');
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Actualizando...'; }
  try {
    const res = await fetchWithTimeout(API_BACKOFFICE + '/api/admin/recuperar-clave/confirmar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identificador, codigo, nuevaClave })
    }, 20000);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showResetError(data.error || 'No se pudo restablecer la contraseña.');
      return;
    }
    document.getElementById('recCodigo').value = '';
    document.getElementById('recClaveNueva').value = '';
    document.getElementById('recClaveConfirm').value = '';
    volverAlLogin();
    showToast('Contraseña restablecida con éxito. Ya puede iniciar sesión.', 'ok', 4500);
  } catch (e) {
    showResetError('No se pudo conectar con el servidor.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Restablecer contraseña'; }
  }
}

export function toggleAdminPw() {
  const inp = document.getElementById('aClave');
  const icoOpen = inp.parentElement.querySelector('.pw-ico-open');
  const icoHide = inp.parentElement.querySelector('.pw-ico-hide');
  if (inp.type === 'password') { inp.type = 'text'; icoOpen.style.display = 'none'; icoHide.style.display = 'block'; }
  else { inp.type = 'password'; icoOpen.style.display = 'block'; icoHide.style.display = 'none'; }
}

export async function loginAdmin() {
  const u = document.getElementById('aUsuario').value.trim();
  const c = document.getElementById('aClave').value;
  const btn = document.getElementById('btnAdminLogin');
  hideAdminError();
  if (!u || !c) { showAdminError('Ingrese usuario y contraseña.'); return; }
  btn.disabled = true;
  btn.querySelector('.btn-text').style.display = 'none';
  btn.querySelector('.btn-loading').style.display = 'inline';
  try {
    const res = await fetchWithTimeout(API_BACKOFFICE + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: u, clave: c })
    }, 20000);
    if (res.ok) {
      const data = await res.json();
      setAdminSession(data);
      document.getElementById('adminLogin').classList.remove('abierto');
      document.getElementById('aClave').value = '';
      entrarDash();
    } else {
      const data = await res.json().catch(() => null);
      showAdminError((data && data.error) ? data.error : 'Usuario o contraseña incorrectos.');
    }
  } catch (e) {
    showAdminError('No se pudo conectar con el servidor.');
  }
  btn.disabled = false;
  btn.querySelector('.btn-text').style.display = 'inline';
  btn.querySelector('.btn-loading').style.display = 'none';
}

function getRolActual() {
  const perfil = getAdminProfile();
  return ((perfil && perfil.rol) || 'SUPERADMIN').toUpperCase();
}

function aplicarRbacSidebar() {
  const perfil = getAdminProfile() || { usuario: 'admin', rol: 'SUPERADMIN' };
  const roleTag = document.getElementById('adminRoleBadge');
  if (roleTag) roleTag.textContent = `${perfil.usuario} · ${perfil.rol}`;

  const rol = getRolActual();
  const permitidasPorRol = {
    SUPERADMIN: ['dashboard', 'qr', 'reservas', 'calendario', 'habitaciones', 'limpieza', 'caja', 'tarifas', 'seguridad'],
    RECEPCION: ['qr', 'reservas', 'calendario', 'habitaciones', 'limpieza', 'seguridad'],
    CAJA: ['dashboard', 'caja', 'reservas', 'seguridad'],
    HOUSEKEEPING: ['limpieza', 'habitaciones', 'seguridad']
  };
  const permitidas = permitidasPorRol[rol] || permitidasPorRol.RECEPCION;
  document.querySelectorAll('.admin-shell aside button[data-tab]').forEach(btn => {
    btn.style.display = permitidas.includes(btn.dataset.tab) ? 'flex' : 'none';
    if (btn.dataset.tab === 'seguridad') {
      const sp = btn.querySelector('span');
      if (sp) sp.textContent = rol === 'SUPERADMIN' ? 'Seguridad & Usuarios' : 'Mi Cuenta';
    }
  });
  return permitidas[0] || 'qr';
}

function entrarDash() {
  document.getElementById('adminDash')?.classList.add('abierto');
  const tabInicial = aplicarRbacSidebar();
  cambiarTab(tabInicial);
}

export function salirAdmin() {
  detenerCamaraQr();
  const tk = getAdminToken();
  const rt = getAdminRefreshToken();
  if (tk || rt) {
    fetch(API_BACKOFFICE + '/api/admin/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tk, refreshToken: rt })
    }).catch(() => {});
  }
  setAdminSession(null);
  cerrarAdmin();

  // Llevar siempre directo al inicio (cabecera / hero), nunca abajo en el footer
  if (window.location.hash && window.location.hash !== '#inicio') {
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
  document.getElementById('header')?.classList.remove('scrolled');
}

export function cambiarTab(tab) {
  if (tab !== 'qr') detenerCamaraQr();
  document.querySelectorAll('.admin-shell aside button[data-tab]').forEach(b => b.classList.toggle('activo', b.dataset.tab === tab));
  if (tab === 'dashboard') renderDashboardEjecutivo();
  else if (tab === 'qr') renderQrScanner();
  else if (tab === 'reservas') renderReservas();
  else if (tab === 'calendario') renderCalendario();
  else if (tab === 'habitaciones') renderHabitacionesAdmin();
  else if (tab === 'limpieza') renderLimpieza();
  else if (tab === 'caja') renderCaja();
  else if (tab === 'tarifas') renderTarifas();
  else if (tab === 'seguridad') renderSeguridadAdmin();
}

export function renderAdminPanel() {
  if (!document.getElementById('adminDash')?.classList.contains('abierto')) return;
  const activo = document.querySelector('.admin-shell aside button.activo');
  if (activo) cambiarTab(activo.dataset.tab);
}

// ── 1. Monitoreo de Reservas ──
async function renderReservas() {
  document.getElementById('dashTitulo').textContent = tSafe('mon_titulo') || 'Monitoreo de reservas';
  const cont = document.getElementById('dashContenido');
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas');
    if (!res.ok) throw new Error('offline');
    const rs = await res.json();
    reservasCacheAdmin = rs;
    if (!rs.length) {
      cont.innerHTML = '<p style="color:#888">' + escapeHtml(tSafe('mon_sin_reservas')) + '</p>';
      return;
    }

    const conf = rs.filter(r => r.estado === 'Confirmada');
    const pend = rs.filter(r => r.estado === 'Pendiente');
    const canc = rs.filter(r => r.estado === 'Cancelada');
    const ingConf = conf.reduce((s, r) => s + Number(r.total || 0), 0);
    const alojados = rs.filter(r => r.estadoEstadia === 'CHECKED_IN').length;
    const checkinHoy = rs.filter(r => r.checkinHoy).length;
    const checkoutHoy = rs.filter(r => r.checkoutHoy).length;

    const kpis = `
      <div class="tarjetas-kpi">
        <div class="kpi"><div class="num">${rs.length}</div><div class="lbl">${escapeHtml(tSafe('mon_total'))}</div></div>
        <div class="kpi"><div class="num">${conf.length}</div><div class="lbl">${escapeHtml(tSafe('mon_confirmadas'))}</div></div>
        <div class="kpi"><div class="num">${pend.length}</div><div class="lbl">${escapeHtml(tSafe('mon_pendientes'))}</div></div>
        <div class="kpi"><div class="num">${alojados}</div><div class="lbl">En Hotel (QR)</div></div>
        <div class="kpi"><div class="num">S/ ${Number(ingConf).toLocaleString('en-US')}</div><div class="lbl">${escapeHtml(tSafe('mon_ingresos'))}</div></div>
        ${checkinHoy ? `<div class="kpi kpi-alert"><div class="num">${checkinHoy}</div><div class="lbl">${escapeHtml(tSafe('mon_checkin_hoy'))}</div></div>` : ''}
        ${checkoutHoy ? `<div class="kpi kpi-alert"><div class="num">${checkoutHoy}</div><div class="lbl">${escapeHtml(tSafe('mon_checkout_hoy'))}</div></div>` : ''}
      </div>`;

    const rolActual = getRolActual();
    const puedeOperar = rolActual === 'SUPERADMIN' || rolActual === 'RECEPCION';
    const puedeEliminar = rolActual === 'SUPERADMIN';
    const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    const porVencerHoy = rs.filter(r =>
      r.estado !== 'Cancelada' &&
      String(r.estadoEstadia || '').toUpperCase() === 'CHECKED_IN' &&
      r.fechaSalida && r.fechaSalida <= hoyIso
    );
    const alertaBanner = (puedeOperar && porVencerHoy.length > 0)
      ? `<div class="checkout-alert-banner">
           <div class="checkout-alert-copy">
             <span class="checkout-alert-ico">${svgIcon('clock')}</span>
             <div>
               <b>${porVencerHoy.length} ${porVencerHoy.length === 1 ? 'habitación con Check-out por vencer hoy' : 'habitaciones con Check-out por vencer hoy'}</b>
               <span>El sistema avisa automáticamente al correo de recepción para coordinar salida o días adicionales.</span>
             </div>
           </div>
           <button type="button" class="btn-sm btn-avisar-co btn-ico-inline" id="btnEnviarAlertasCheckoutLote">${svgIcon('mail')} Enviar avisos ahora</button>
         </div>`
      : '';

    const filtros = `
      <div class="mon-toolbar-card">
        <div class="mon-search-wrap">
          <span class="mon-search-ico">${svgIcon('search')}</span>
          <input type="text" id="filtroReservas" placeholder="${escapeHtml(tSafe('mon_buscar') || 'Buscar por código, huésped, DNI o habitación...')}">
        </div>
        <div class="mon-pill-group" id="monEstadoPills">
          <button type="button" class="mon-pill activo" data-est="">Todos (${rs.length})</button>
          <button type="button" class="mon-pill" data-est="Pendiente">Pendientes (${pend.length})</button>
          <button type="button" class="mon-pill" data-est="Confirmada">Confirmadas (${conf.length})</button>
          <button type="button" class="mon-pill" data-est="Cancelada">Canceladas (${canc.length})</button>
        </div>
        <select id="filtroPago" class="filtro-select" aria-label="Filtrar por método de pago">
          <option value="">Todos los pagos</option>
          <option value="yape">Yape</option>
          <option value="plin">Plin</option>
          <option value="transferencia">Transferencia bancaria</option>
          <option value="interbancaria">Interbancaria (CCI)</option>
          <option value="efectivo">Efectivo</option>
        </select>
        <div class="mon-toolbar-actions">
          ${puedeOperar ? `<button type="button" class="btn-sm btn-manual-res btn-ico-inline" id="btnAbrirReservaManual">${svgIcon('calendarPlus')} + Reserva Manual</button>` : ''}
          <button type="button" class="btn-sm btn-confirmar btn-ico-inline" id="btnExportarExcelMon">${svgIcon('excel')} Excel (.xlsx)</button>
          ${puedeOperar ? `<button type="button" class="btn-sm btn-confirmar btn-ico-inline" id="btnIrQr">${svgIcon('qr')} Escáner QR</button>` : '<span class="chip-metodo">Modo consulta (Rol ' + escapeHtml(rolActual) + ')</span>'}
        </div>
      </div>`;

    const filas = rs.map(r => {
      const codSafe = escapeHtml(r.codigo);
      const pagoNorm = (r.metodoPago || 'efectivo').toLowerCase();
      const esBilletera = pagoNorm === 'yape' || pagoNorm === 'plin' || pagoNorm === 'transferencia' || pagoNorm === 'interbancaria';
      const pagoIcon = pagoNorm === 'yape'
        ? `<span class="badge-pago yape">${escapeHtml(tSafe('mon_badge_yape') || 'Yape')}</span>`
        : pagoNorm === 'plin'
          ? `<span class="badge-pago plin">${escapeHtml(tSafe('mon_badge_plin') || 'Plin')}</span>`
          : pagoNorm === 'transferencia'
            ? '<span class="badge-pago transferencia">Transferencia</span>'
            : pagoNorm === 'interbancaria'
              ? '<span class="badge-pago interbancaria">Interbancaria CCI</span>'
              : `<span class="badge-pago efectivo">${escapeHtml(tSafe('mon_badge_efectivo') || 'Efectivo')}</span>`;
      const hoyBadge = r.checkinHoy ? `<span class="badge-hoy checkin">${escapeHtml(tSafe('mon_checkin_hoy'))}</span>`
        : r.checkoutHoy ? `<span class="badge-hoy checkout">${escapeHtml(tSafe('mon_checkout_hoy'))}</span>` : '';
      const verifBadge = r.documentoVerificado ? `<span class="badge-verif" title="Identidad verificada (RENIEC / SUNAT)">${svgIcon('check')} ${escapeHtml(r.tipoDocumento || 'DNI')}</span>` : '';
      const rowCls = `row-${(r.estado || 'pendiente').toLowerCase()}`;
      const nochesNum = Number(r.noches || 0);
      const estQrUp = String(r.estadoEstadia || 'PENDIENTE').toUpperCase();
      const yaEscaneadaQr = estQrUp === 'CHECKED_IN' || estQrUp === 'CHECKED_OUT';
      const puedeReasignarHab = puedeOperar && r.estado !== 'Cancelada' && estQrUp !== 'CHECKED_OUT';
      const puedeExtender = puedeOperar && r.estado !== 'Cancelada' && estQrUp !== 'CHECKED_OUT';
      const puedeCheckoutDirecto = puedeOperar && r.estado !== 'Cancelada' && estQrUp === 'CHECKED_IN';
      const puedeAvisarCheckout = puedeOperar && r.estado !== 'Cancelada' && estQrUp !== 'CHECKED_OUT' && (estQrUp === 'CHECKED_IN' || r.checkoutHoy);
      const vencidoHoy = r.estado !== 'Cancelada' && estQrUp === 'CHECKED_IN' && r.fechaSalida && r.fechaSalida < hoyIso;
      const waHuespedUrl = (puedeCheckoutDirecto && r.telefono) ? construirUrlWhatsappCheckout(r, vencidoHoy) : '';

      return `
      <tr class="${escapeHtml(rowCls)}" data-estado="${escapeHtml(r.estado || '')}" data-pago="${escapeHtml(pagoNorm)}">
        <td data-label="Reserva">
          <div class="res-cell-stack">
            <div class="res-code-row"><b>${codSafe}</b>${hoyBadge}</div>
            <span class="res-sub">${escapeHtml(r.tipoHabitacion)}</span>
          </div>
        </td>
        <td data-label="Huésped">
          <div class="res-cell-stack">
            <b>${escapeHtml(r.nombre)}</b>
            <span class="res-sub">${escapeHtml(r.tipoDocumento || 'DNI')}: ${escapeHtml(r.dni)} ${verifBadge}</span>
          </div>
        </td>
        <td data-label="Habitación" style="white-space:nowrap">
          ${puedeReasignarHab
            ? `<div class="res-hab-inline"><input id="hab_${codSafe}" value="${escapeHtml(r.numeroHabitacion || '')}" placeholder="Ej: 204" class="input-hab"><button class="btn-sm btn-confirmar" data-asignar-hab="${codSafe}">OK</button></div>`
            : `<b>${escapeHtml(r.numeroHabitacion || 'Sin asignar')}</b>`}
        </td>
        <td data-label="Estadía">
          <div class="res-cell-stack">
            <span style="white-space:nowrap">${escapeHtml(r.fechaEntrada)} → ${escapeHtml(r.fechaSalida)}</span>
            <span class="res-sub">${nochesNum} ${nochesNum === 1 ? 'noche' : 'noches'}</span>
          </div>
        </td>
        <td data-label="Total / Pago">
          <div class="res-cell-stack">
            <b>S/ ${Number(r.total || 0).toLocaleString('en-US')}</b>
            <div>${pagoIcon}</div>
          </div>
        </td>
        <td data-label="Estado & QR">
          <div class="res-cell-stack">
            <div><span class="estado ${escapeHtml(r.estado)}">${escapeHtml(r.estado)}</span></div>
            <div>${badgeEstadoEstadia(r.estadoEstadia, r.estado)}</div>
            ${vencidoHoy ? '<div class="estadia-ts" style="color:#e11d48;font-weight:700;">Check-out vencido</div>' : ''}
            ${r.checkinRealEn ? `<div class="estadia-ts">In: ${escapeHtml(formatearFechaHora(r.checkinRealEn))}</div>` : ''}
            ${r.checkoutRealEn ? `<div class="estadia-ts">Out: ${escapeHtml(formatearFechaHora(r.checkoutRealEn))}</div>` : ''}
            ${r.alertaCheckoutEnviadaEn ? `<div class="estadia-ts" style="color:#b45309;">Aviso correo: ${escapeHtml(formatearFechaHora(r.alertaCheckoutEnviadaEn))}</div>` : ''}
          </div>
        </td>
        <td data-label="Acciones" class="td-acciones">
          <div class="res-actions-grid">
            ${esBilletera ? `<button class="btn-sm btn-voucher-ver btn-ico-inline" data-ver-voucher="${codSafe}" title="Ver y ampliar comprobante Yape/Plin">${svgIcon('receipt')} Ver Voucher</button>` : ''}
            <button class="btn-sm btn-qr-ver btn-ico-inline" data-ver-qr="${codSafe}">${svgIcon('qr')} QR</button>
            ${puedeCheckoutDirecto ? `<button class="btn-sm btn-checkout-dir btn-ico-inline" data-checkout-dir="${codSafe}" title="Registrar salida y enviar la habitación a Limpieza">${svgIcon('logOut')} Check-out</button>` : ''}
            ${puedeExtender ? `<button class="btn-sm btn-extender btn-ico-inline" data-extender-cod="${codSafe}" title="Agregar noches adicionales si el huésped desea quedarse más días">${svgIcon('calendarPlus')} + Extender</button>` : ''}
            ${puedeAvisarCheckout ? `<button class="btn-sm btn-avisar-co btn-ico-inline" data-avisar-co="${codSafe}" title="Enviar correo de aviso de Check-out a recepción y huésped">${svgIcon('mail')} Avisar Check-out</button>` : ''}
            ${waHuespedUrl ? `<a class="btn-sm btn-wa-huesped btn-ico-inline" href="${escapeHtml(waHuespedUrl)}" target="_blank" rel="noopener" title="Escribir al huésped por WhatsApp">${svgIcon('message')} WhatsApp</a>` : ''}
            ${!yaEscaneadaQr && puedeOperar && r.estado !== 'Confirmada' ? `<button class="btn-sm btn-confirmar btn-ico-inline" data-estado-cod="${codSafe}" data-estado-val="Confirmada" data-pago-tipo="${escapeHtml(pagoNorm)}" data-monto="${Number(r.total || 0)}">${svgIcon('check')} ${pagoNorm === 'efectivo' ? 'Cobrar Efectivo' : escapeHtml(tSafe('mon_confirmar'))}</button>` : ''}
            ${!yaEscaneadaQr && puedeOperar && r.estado !== 'Cancelada' ? (esBilletera
              ? `<button class="btn-sm btn-cancelar btn-ico-inline" data-cancel-con-voucher="${codSafe}" title="Debe revisar el voucher antes de cancelar este pago">${svgIcon('x')} Revisar y Cancelar</button>`
              : `<button class="btn-sm btn-cancelar btn-ico-inline" data-estado-cod="${codSafe}" data-estado-val="Cancelada">${svgIcon('x')} ${escapeHtml(tSafe('mon_cancelar'))}</button>`) : ''}
            ${puedeEliminar ? `<button class="btn-sm btn-eliminar btn-ico-inline" data-del-cod="${codSafe}" title="Eliminar esta reserva definitivamente">${svgIcon('trash')} ${escapeHtml(tSafe('mon_eliminar'))}</button>` : ''}
          </div>
        </td>
      </tr>`;
    }).join('');

    cont.innerHTML = kpis + alertaBanner + filtros + `
      <div class="res-sub" id="monCountLabel" style="margin:0 0 8px 4px;">Mostrando ${rs.length} de ${rs.length} reservas</div>
      <div class="tabla-wrap">
        <table class="tabla tabla-responsive-cards" id="tablaReservas">
          <thead>
            <tr>
              <th>${escapeHtml(tSafe('mon_th_codigo') || 'Reserva')}</th>
              <th>${escapeHtml(tSafe('mon_th_huesped') || 'Huésped')}</th>
              <th>${escapeHtml(tSafe('mon_th_hab') || 'Habitación')}</th>
              <th>${escapeHtml(tSafe('mon_th_fechas') || 'Estadía')}</th>
              <th>${escapeHtml(tSafe('mon_th_total') || 'Total / Pago')}</th>
              <th>${escapeHtml(tSafe('mon_th_estado') || 'Estado & QR')}</th>
              <th>${escapeHtml(tSafe('mon_th_acciones') || 'Acciones')}</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
        </table>
      </div>`;

    let estadoActivo = '';
    const filtrar = () => {
      const q = (document.getElementById('filtroReservas')?.value || '').trim().toLowerCase();
      const pago = document.getElementById('filtroPago')?.value || '';
      let visibles = 0;
      document.querySelectorAll('#tablaReservas tbody tr').forEach(tr => {
        const matchQ = !q || tr.textContent.toLowerCase().includes(q);
        const matchS = !estadoActivo || tr.dataset.estado === estadoActivo;
        const matchP = !pago || tr.dataset.pago === pago;
        const show = matchQ && matchS && matchP;
        tr.style.display = show ? '' : 'none';
        if (show) visibles++;
      });
      const lbl = document.getElementById('monCountLabel');
      if (lbl) lbl.textContent = `Mostrando ${visibles} de ${rs.length} reservas`;
    };

    document.getElementById('btnAbrirReservaManual')?.addEventListener('click', () => abrirModalReservaManual());
    document.getElementById('btnExportarExcelMon')?.addEventListener('click', e => exportarReporteExcelProfesional(e.currentTarget));
    document.getElementById('btnIrQr')?.addEventListener('click', () => cambiarTab('qr'));
    document.getElementById('btnEnviarAlertasCheckoutLote')?.addEventListener('click', () => ejecutarAlertasCheckoutLote());
    let deb;
    document.getElementById('filtroReservas')?.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(filtrar, 150); });
    document.getElementById('filtroPago')?.addEventListener('change', filtrar);
    document.querySelectorAll('#monEstadoPills .mon-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        estadoActivo = pill.dataset.est || '';
        document.querySelectorAll('#monEstadoPills .mon-pill').forEach(p => p.classList.toggle('activo', p === pill));
        filtrar();
      });
    });

    cont.querySelectorAll('[data-ver-qr]').forEach(b => b.addEventListener('click', () => {
      const r = reservasCacheAdmin.find(x => x.codigo === b.dataset.verQr);
      if (r) mostrarPaseEnVisor({ ...r, qrPayload: construirQrPayload(r.codigo, r.qrToken || r.codigo) }, true);
    }));
    cont.querySelectorAll('[data-ver-voucher]').forEach(b => b.addEventListener('click', () => abrirModalVoucherAdmin(b.dataset.verVoucher, false)));
    cont.querySelectorAll('[data-cancel-con-voucher]').forEach(b => b.addEventListener('click', () => abrirModalVoucherAdmin(b.dataset.cancelConVoucher, true)));
    cont.querySelectorAll('[data-asignar-hab]').forEach(b => b.addEventListener('click', () => asignarHabitacion(b.dataset.asignarHab)));
    cont.querySelectorAll('[data-checkout-dir]').forEach(b => b.addEventListener('click', () => registrarCheckoutDirectoAdmin(b.dataset.checkoutDir)));
    cont.querySelectorAll('[data-extender-cod]').forEach(b => b.addEventListener('click', () => extenderEstadiaAdmin(b.dataset.extenderCod)));
    cont.querySelectorAll('[data-avisar-co]').forEach(b => b.addEventListener('click', () => enviarAlertaCheckoutAdmin(b.dataset.avisarCo)));
    cont.querySelectorAll('[data-estado-cod]').forEach(b => b.addEventListener('click', () => accionReservaBackend(b.dataset.estadoCod, b.dataset.estadoVal, b.dataset.pagoTipo, Number(b.dataset.monto || 0))));
    cont.querySelectorAll('[data-del-cod]').forEach(b => b.addEventListener('click', () => eliminarReservaBackend(b.dataset.delCod)));
  } catch (e) {
    if (e.message === '401') return;
    renderReservasLocal();
  }
}

export function cerrarModalVoucher() {
  cerrarLightboxVoucher();
  document.getElementById('modalVoucherAdmin')?.classList.remove('abierto');
}

function aplicarTransformLightbox() {
  const img = document.getElementById('vlbImg');
  const lbl = document.getElementById('vlbZoomLbl');
  if (lbl) lbl.textContent = `${Math.round(vlbZoom * 100)}%`;
  if (!img) return;
  const natW = img.naturalWidth || 640;
  const baseW = Math.min(window.innerWidth * 0.88, Math.max(natW, 540));
  img.style.maxWidth = 'none';
  img.style.width = `${Math.round(baseW * vlbZoom)}px`;
  img.style.transform = vlbRot ? `rotate(${vlbRot}deg)` : '';
  img.style.margin = vlbRot % 180 !== 0 ? '90px auto' : '0 auto';
  img.style.cursor = vlbZoom > 1.2 ? 'zoom-out' : 'zoom-in';
}

export function abrirLightboxVoucher(src, titulo) {
  const lb = document.getElementById('voucherLightbox');
  const img = document.getElementById('vlbImg');
  const tit = document.getElementById('vlbTitle');
  if (!lb || !img || !src) return;
  vlbZoom = 1;
  vlbRot = 0;
  if (tit) tit.textContent = titulo || 'Comprobante ampliado';
  img.onload = () => aplicarTransformLightbox();
  img.src = src;
  aplicarTransformLightbox();
  lb.classList.add('abierto');
}

export function cerrarLightboxVoucher() {
  document.getElementById('voucherLightbox')?.classList.remove('abierto');
}

export function zoomLightbox(delta) {
  vlbZoom = Math.min(3.5, Math.max(0.5, Number((vlbZoom + delta).toFixed(2))));
  aplicarTransformLightbox();
}

export function resetLightbox() {
  vlbZoom = 1;
  vlbRot = 0;
  aplicarTransformLightbox();
}

export function rotarLightbox() {
  vlbRot = (vlbRot + 90) % 360;
  aplicarTransformLightbox();
}

async function abrirModalVoucherAdmin(codigo, modoCancelar = false) {
  const m = document.getElementById('modalVoucherAdmin');
  const cont = document.getElementById('vaContenido');
  const tit = document.getElementById('vaTitulo');
  const chip = document.getElementById('vaEstadoChip');
  if (!m || !cont) return;
  if (tit) tit.textContent = `Comprobante · ${codigo}`;
  if (chip) { chip.textContent = 'Cargando...'; chip.className = 'estado Pendiente'; }
  cont.innerHTML = '<div class="qr-alert info">Cargando comprobante...</div>';
  m.classList.add('abierto');

  const rol = getRolActual();
  const puedeVerificar = rol === 'SUPERADMIN' || rol === 'RECEPCION';
  const resInfo = reservasCacheAdmin.find(x => x.codigo === codigo);

  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/pagos/reserva/' + encodeURIComponent(codigo));
    if (!res.ok) {
      if (chip) { chip.textContent = 'Sin voucher'; chip.className = 'estado Pendiente'; }
      cont.innerHTML = `
        <div class="qr-alert warn">No se encontró un comprobante registrado para esta reserva todavía.</div>
        ${puedeVerificar && resInfo && resInfo.estado !== 'Cancelada' ? `
          <div class="voucher-actions-bar">
            <button type="button" class="btn-sm btn-cancelar btn-ico-inline" id="btnCancelarSinVoucher" style="padding:12px 18px;">${svgIcon('x')} Cancelar Reserva (Sin Voucher)</button>
          </div>` : ''}`;
      document.getElementById('btnCancelarSinVoucher')?.addEventListener('click', async () => {
        cerrarModalVoucher();
        await accionReservaBackend(codigo, 'Cancelada');
      });
      return;
    }
    const p = await res.json();
    const resCancelada = Boolean(resInfo && String(resInfo.estado || '').toLowerCase() === 'cancelada');
    const yaEscaneadaQr = Boolean(resInfo && (resInfo.estadoEstadia === 'CHECKED_IN' || resInfo.estadoEstadia === 'CHECKED_OUT'));
    const rechazado = p.estado === 'RECHAZADO' || resCancelada;
    const aprobado = !rechazado && (p.estado === 'APROBADO' || p.estado === 'APROBADO_AUTO');
    if (chip) {
      chip.textContent = aprobado ? 'Aprobado' : rechazado ? 'Cancelada' : 'Pendiente';
      chip.className = 'estado ' + (aprobado ? 'Confirmada' : rechazado ? 'Cancelada' : 'Pendiente');
    }

    const metodoUpper = (p.metodo || 'YAPE').toUpperCase();
    const montoFmt = Number(p.monto || 0).toFixed(2);
    const avisoCancelar = rechazado
      ? '<div class="qr-alert err" style="margin-bottom:14px;"><b>Reserva cancelada · Pago rechazado.</b> Este comprobante queda solo como registro histórico.</div>'
      : yaEscaneadaQr
        ? `<div class="qr-alert ok" style="margin-bottom:14px;"><b>Reserva ya escaneada por QR (${escapeHtml(resInfo.estadoEstadia)}).</b> El comprobante está cerrado y no puede volver a confirmarse ni rechazarse.</div>`
        : (modoCancelar
          ? '<div class="qr-alert warn" style="margin-bottom:14px;"><b>Verificación obligatoria:</b> Revise el comprobante adjunto antes de rechazar el pago y cancelar la reserva.</div>'
          : '');
    const visorHtml = p.voucherImagen
      ? `
      <div class="va-viewer-card">
        <div class="va-viewer-bar">
          <div class="va-zoom-group">
            <button type="button" class="va-tool-btn btn-ico-inline" id="vaBtnZoomOut" title="Alejar">${svgIcon('zoomOut')}</button>
            <span class="va-zoom-val" id="vaZoomLbl">100%</span>
            <button type="button" class="va-tool-btn btn-ico-inline" id="vaBtnZoomIn" title="Acercar">${svgIcon('zoomIn')}</button>
            <button type="button" class="va-tool-btn" id="vaBtnZoomReset" title="Restablecer">100%</button>
            <button type="button" class="va-tool-btn btn-ico-inline" id="vaBtnRotar" title="Rotar 90°">${svgIcon('rotate')} Rotar</button>
          </div>
          <div class="va-zoom-group">
            <button type="button" class="va-tool-btn primary btn-ico-inline" id="vaBtnFullscreen">${svgIcon('expand')} Ampliar</button>
            <a class="va-tool-btn btn-ico-inline" href="${escapeHtml(p.voucherImagen)}" download="voucher-${escapeHtml(codigo)}.jpg" style="text-decoration:none;">${svgIcon('download')} Guardar</a>
          </div>
        </div>
        <div class="va-canvas-wrap" id="vaCanvasWrap">
          <img id="vaZoomImg" src="${escapeHtml(p.voucherImagen)}" alt="Comprobante de pago">
        </div>
        <div class="va-viewer-hint">Haz clic en la captura o en <b>Ampliar</b> para verla en pantalla completa · Usa los botones de zoom para leer el monto y N° de operación.</div>
      </div>`
      : `
      <div class="va-viewer-card" style="padding:28px;color:#cbd5e1;text-align:center;justify-content:center;min-height:260px;">
        <div style="display:grid;place-items:center;width:54px;height:54px;margin:0 auto 12px;border-radius:16px;background:rgba(16,185,129,0.16);color:#6ee7b7;">${svgIcon('receipt', 'ui-ico-lg')}</div>
        <b style="color:#fff;margin-bottom:6px;">Sin captura adjunta</b>
        <p style="font-size:.84rem;color:#94a3b8;max-width:340px;margin:0 auto;">El huésped reportó pago por ${escapeHtml(metodoUpper)} sin subir imagen. Verifique el abono exacto de S/ ${montoFmt} directamente en su app (920 755 995).</p>
      </div>`;

    const habTexto = resInfo
      ? `${resInfo.tipoHabitacion || ''}${resInfo.numeroHabitacion ? ' · #' + resInfo.numeroHabitacion : ''}`
      : '—';

    cont.innerHTML = `
      ${avisoCancelar}
      <div class="va-split">
        ${visorHtml}
        <div class="va-info-col">
          <div class="va-amount-banner">
            <span>Monto exacto a verificar</span>
            <b>S/ ${montoFmt}</b>
            <small>${escapeHtml(metodoUpper)} · Destino: 920 755 995</small>
          </div>
          <div class="pase-detalles-grid">
            <div><span>Huésped</span><b>${escapeHtml(resInfo?.nombre || '—')}</b></div>
            <div><span>Documento</span><b>${resInfo ? escapeHtml((resInfo.tipoDocumento || 'DNI') + ': ' + (resInfo.dni || '—')) : '—'}</b></div>
            <div><span>Habitación</span><b>${escapeHtml(habTexto)}</b></div>
            <div><span>Fechas</span><b>${resInfo ? escapeHtml(resInfo.fechaEntrada + ' → ' + resInfo.fechaSalida) : '—'}</b></div>
            <div><span>N° Operación</span><b>${escapeHtml(p.numeroOperacion || 'No indicado')}</b></div>
            <div><span>Voucher</span><b>${escapeHtml(p.voucher || '—')}</b></div>
            <div><span>Estado Pago</span><b>${escapeHtml(rechazado ? 'RECHAZADO' : p.estado)}</b></div>
            <div><span>Reportado</span><b>${escapeHtml(formatearFechaHora(p.creadoEn))}</b></div>
          </div>
          ${!rechazado && !yaEscaneadaQr ? `
          <div class="va-checklist">
            <b>Verificación rápida antes de aprobar:</b>
            <span>1. El monto recibido coincide con <b>S/ ${montoFmt}</b>.</span>
            <span>2. El abono ingresó al número <b>920 755 995</b> (${escapeHtml(metodoUpper)}).</span>
            <span>3. Fecha, hora y N° de operación son válidos y recientes.</span>
          </div>` : ''}
          ${p.verificadoPor ? `<p class="panel-hint" style="margin:0;">Verificado por <b>${escapeHtml(p.verificadoPor)}</b> (${escapeHtml(formatearFechaHora(p.verificadoEn))})</p>` : ''}
          ${puedeVerificar && !rechazado && !yaEscaneadaQr ? `
            <div class="voucher-actions-bar" style="margin-top:4px;">
              ${!aprobado ? `<button type="button" class="btn btn-primario btn-ico-inline" id="btnAprobarVoucher">${svgIcon('check')} Aprobar Pago y Confirmar</button>` : ''}
              <button type="button" class="btn-sm btn-cancelar btn-ico-inline" id="btnRechazarVoucher" style="padding:12px 18px;">${svgIcon('x')} Rechazar Pago y Cancelar Reserva</button>
            </div>` : ''}
        </div>
      </div>
    `;

    // Controles interactivos de zoom y rotación dentro del modal
    if (p.voucherImagen) {
      let vaZoom = 1;
      let vaRot = 0;
      const imgEl = document.getElementById('vaZoomImg');
      const lblEl = document.getElementById('vaZoomLbl');
      const aplicarInlineZoom = () => {
        if (lblEl) lblEl.textContent = `${Math.round(vaZoom * 100)}%`;
        if (!imgEl) return;
        if (vaZoom <= 1) {
          imgEl.style.maxWidth = '100%';
          imgEl.style.width = vaZoom < 1 ? `${Math.round(vaZoom * 100)}%` : 'auto';
        } else {
          imgEl.style.maxWidth = 'none';
          imgEl.style.width = `${Math.round(vaZoom * 100)}%`;
        }
        imgEl.style.transform = vaRot ? `rotate(${vaRot}deg)` : '';
        imgEl.style.margin = vaRot % 180 !== 0 ? '60px auto' : '0 auto';
      };

      document.getElementById('vaBtnZoomIn')?.addEventListener('click', () => {
        vaZoom = Math.min(3, Number((vaZoom + 0.35).toFixed(2)));
        aplicarInlineZoom();
      });
      document.getElementById('vaBtnZoomOut')?.addEventListener('click', () => {
        vaZoom = Math.max(0.65, Number((vaZoom - 0.35).toFixed(2)));
        aplicarInlineZoom();
      });
      document.getElementById('vaBtnZoomReset')?.addEventListener('click', () => {
        vaZoom = 1;
        vaRot = 0;
        aplicarInlineZoom();
      });
      document.getElementById('vaBtnRotar')?.addEventListener('click', () => {
        vaRot = (vaRot + 90) % 360;
        aplicarInlineZoom();
      });
      const abrirFull = () => abrirLightboxVoucher(p.voucherImagen, `Comprobante ${codigo} · S/ ${montoFmt} (${metodoUpper})`);
      document.getElementById('vaBtnFullscreen')?.addEventListener('click', abrirFull);
      imgEl?.addEventListener('click', abrirFull);
    }

    document.getElementById('btnAprobarVoucher')?.addEventListener('click', () => verificarVoucherBackend(p.id, true));
    document.getElementById('btnRechazarVoucher')?.addEventListener('click', async () => {
      const ok = await confirmarAccionModal({
        titulo: 'Rechazar comprobante y cancelar',
        mensaje: `¿Confirma que revisó el voucher de S/ ${montoFmt} y desea rechazar el pago y cancelar la reserva ${codigo}?`,
        detalle: 'Las fechas reservadas se liberarán automáticamente.',
        textoConfirmar: 'Sí, rechazar y cancelar',
        variante: 'danger'
      });
      if (!ok) return;
      verificarVoucherBackend(p.id, false);
    });
  } catch (e) {
    if (e.message !== '401') cont.innerHTML = '<div class="qr-alert err">Error cargando el comprobante.</div>';
  }
}

async function verificarVoucherBackend(pagoId, aprobar) {
  const lockKey = 'pago:' + pagoId;
  if (operacionesEnCurso.has(lockKey)) return;
  operacionesEnCurso.add(lockKey);
  const btnAp = document.getElementById('btnAprobarVoucher');
  const btnRe = document.getElementById('btnRechazarVoucher');
  if (btnAp) btnAp.disabled = true;
  if (btnRe) btnRe.disabled = true;
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/pagos/' + encodeURIComponent(pagoId) + '/verificar', {
      method: 'POST',
      body: JSON.stringify({ aprobar })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      showToast(d.error || 'No se pudo actualizar el pago.', res.status === 409 ? 'warn' : 'err', 4500);
      if (res.status === 409) {
        cerrarModalVoucher();
        renderReservas();
      }
      return;
    }
    showToast(aprobar ? 'Pago aprobado y reserva CONFIRMADA. Se envió correo al cliente.' : 'Comprobante rechazado y reserva CANCELADA (fechas liberadas).', aprobar ? 'ok' : 'warn', 4200);
    calCache = null;
    cerrarModalVoucher();
    renderReservas();
  } catch (e) {
  } finally {
    operacionesEnCurso.delete(lockKey);
    if (btnAp) btnAp.disabled = false;
    if (btnRe) btnRe.disabled = false;
  }
}

function construirUrlWhatsappCheckout(r, vencido) {
  const limpio = String(r.telefono || '').replace(/[^0-9+]/g, '');
  if (!limpio) return '';
  let digitos = limpio.replace(/\+/g, '');
  if (!limpio.startsWith('+') && digitos.length === 9 && digitos.startsWith('9')) {
    digitos = '51' + digitos;
  }
  if (digitos.length < 8) return '';

  const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const hab = r.numeroHabitacion
    ? `${r.tipoHabitacion || 'Habitación'} · Hab. #${r.numeroHabitacion}`
    : (r.tipoHabitacion || 'Habitación asignada');
  const nochesNum = Number(r.noches || 1);
  const nochesTxt = `${nochesNum} ${nochesNum === 1 ? 'noche' : 'noches'}`;
  const totalTxt = `S/ ${Number(r.total || 0).toFixed(2)}`;
  const metodoTxt = String(r.metodoPago || 'efectivo').toUpperCase();
  const docTxt = `${r.tipoDocumento || 'DNI'}: ${r.dni || '—'}`;

  let estadoSalida = `Salida programada: ${r.fechaSalida}`;
  if (vencido && r.fechaSalida) {
    const fSal = new Date(r.fechaSalida + 'T00:00:00');
    const fHoy = new Date(hoyIso + 'T00:00:00');
    const dias = Math.max(1, Math.round((fHoy - fSal) / 86400000));
    estadoSalida = `Salida programada: ${r.fechaSalida} (vencida hace ${dias} ${dias === 1 ? 'día' : 'días'})`;
  } else if (r.fechaSalida === hoyIso) {
    estadoSalida = `Salida programada: HOY (${r.fechaSalida})`;
  }

  const lineas = [
    `Hola *${r.nombre}*, le saludamos de Recepción de *Hotel Támpur*.`,
    '',
    'Le escribimos respecto a su estadía con el siguiente detalle:',
    `• *Reserva:* ${r.codigo}`,
    `• *Huésped:* ${r.nombre} (${docTxt})`,
    `• *Habitación:* ${hab}`,
    `• *Ingreso:* ${r.fechaEntrada}`,
    `• *${estadoSalida}*`,
    `• *Estadía:* ${nochesTxt} · *Total:* ${totalTxt} (${metodoTxt})`,
    '',
    '¿Podría confirmarnos si ya desocupará la habitación o si desea *extender su estadía por días adicionales*? Quedamos atentos para coordinarlo de inmediato. ¡Muchas gracias!'
  ];
  return `https://wa.me/${digitos}?text=${encodeURIComponent(lineas.join('\n'))}`;
}

async function registrarCheckoutDirectoAdmin(codigo) {
  const lockKey = 'checkout:' + codigo;
  if (operacionesEnCurso.has(lockKey)) return;
  const r = reservasCacheAdmin.find(x => x.codigo === codigo);
  const hab = r?.numeroHabitacion ? `Hab. #${r.numeroHabitacion}` : 'la habitación';
  const ok = await confirmarAccionModal({
    titulo: `Registrar Check-out · ${hab}`,
    mensaje: `¿Registrar salida ahora para ${r ? r.nombre : codigo}?`,
    detalle: `La estadía se marcará como Finalizada y ${hab} pasará automáticamente a Limpieza Pendiente.`,
    textoConfirmar: 'Confirmar Check-out',
    variante: 'warn'
  });
  if (!ok) return;
  operacionesEnCurso.add(lockKey);
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/checkin-out/escanear', {
      method: 'POST',
      body: JSON.stringify({
        codigoQr: codigo,
        accion: 'CHECK_OUT',
        metodoEscaneo: 'PANEL_RECEPCION',
        forzar: true,
        observacion: 'Check-out registrado desde Monitorear reservas'
      })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(d.error || 'No se pudo registrar el Check-out.', res.status === 409 ? 'warn' : 'err', 4500);
      return;
    }
    showToast(d.mensaje || `Check-out registrado. ${hab} enviada a Limpieza Pendiente.`, 'ok', 4600);
    calCache = null;
    renderReservas();
  } catch (e) {
    if (e.message !== '401') showToast('Error de conexión al registrar Check-out.', 'err');
  } finally {
    operacionesEnCurso.delete(lockKey);
  }
}

function obtenerTarifaPorTipo(tipo) {
  const k = String(tipo || 'Simple').toLowerCase();
  return Number(TARIFAS[k] || (k === 'simple' ? 60 : k === 'matrimonial' ? 80 : k === 'queen' ? 120 : 140));
}

function sumarDiasIso(iso, dias) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return '—';
  d.setDate(d.getDate() + dias);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function setExtError(msg) {
  const el = document.getElementById('extError');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('visible', Boolean(msg));
}

function actualizarVistaExtender() {
  const r = extReservaActual;
  if (!r) return;
  const inp = document.getElementById('extNoches');
  const noches = Math.max(1, Math.min(30, parseInt(inp?.value || '1', 10) || 1));
  const tarifa = obtenerTarifaPorTipo(r.tipoHabitacion);
  const costoAdic = tarifa * noches;
  const nuevoTotal = Number(r.total || 0) + costoAdic;

  const elSalAct = document.getElementById('extSalidaActual');
  const elNuevSal = document.getElementById('extNuevaSalida');
  const elAdic = document.getElementById('extCostoAdic');
  const elTot = document.getElementById('extNuevoTotal');
  if (elSalAct) elSalAct.textContent = r.fechaSalida || '—';
  if (elNuevSal) elNuevSal.textContent = sumarDiasIso(r.fechaSalida, noches);
  if (elAdic) elAdic.textContent = `+ S/ ${costoAdic.toFixed(2)} (${noches} × S/ ${tarifa})`;
  if (elTot) elTot.textContent = `S/ ${nuevoTotal.toFixed(2)}`;

  document.querySelectorAll('#extQuickPills .ext-pill').forEach(btn => {
    btn.classList.toggle('activo', Number(btn.dataset.extN) === noches);
  });
}

export function cerrarModalExtender() {
  extReservaActual = null;
  setExtError('');
  document.getElementById('modalExtenderEstadia')?.classList.remove('abierto');
}

function extenderEstadiaAdmin(codigo) {
  const r = reservasCacheAdmin.find(x => x.codigo === codigo);
  if (!r) return;
  extReservaActual = r;
  setExtError('');

  const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  let sugeridas = 1;
  const alertEl = document.getElementById('extVencidoAlert');
  if (r.fechaSalida && r.fechaSalida < hoyIso) {
    const fSal = new Date(r.fechaSalida + 'T00:00:00');
    const fHoy = new Date(hoyIso + 'T00:00:00');
    const diasAtraso = Math.max(1, Math.round((fHoy - fSal) / 86400000));
    sugeridas = Math.min(30, diasAtraso + 1);
    if (alertEl) {
      alertEl.innerHTML = `<b>Check-out vencido hace ${diasAtraso} ${diasAtraso === 1 ? 'día' : 'días'}:</b> sugerimos agregar <b>${sugeridas} noches</b> para cubrir hasta mañana (${sumarDiasIso(hoyIso, 1)}).`;
      alertEl.style.display = 'block';
    }
  } else if (alertEl) {
    alertEl.style.display = 'none';
  }

  const tit = document.getElementById('extTitulo');
  const sub = document.getElementById('extSubtitulo');
  const inp = document.getElementById('extNoches');
  if (tit) tit.textContent = `Extender · ${r.codigo}`;
  if (sub) sub.textContent = `${r.nombre} · ${r.tipoHabitacion}${r.numeroHabitacion ? ' (Hab. #' + r.numeroHabitacion + ')' : ''}`;
  if (inp) inp.value = String(sugeridas);

  actualizarVistaExtender();
  document.getElementById('modalExtenderEstadia')?.classList.add('abierto');
}

export async function confirmarExtensionModal() {
  const r = extReservaActual;
  if (!r) return;
  const lockKey = 'ext:' + r.codigo;
  if (operacionesEnCurso.has(lockKey)) return;

  const noches = parseInt(String(document.getElementById('extNoches')?.value || '').trim(), 10);
  if (isNaN(noches) || noches < 1 || noches > 30) {
    setExtError('Ingrese un número válido entre 1 y 30 noches adicionales.');
    return;
  }

  setExtError('');
  operacionesEnCurso.add(lockKey);
  const btn = document.getElementById('btnConfirmarExtender');
  if (btn) { btn.disabled = true; btn.textContent = 'Verificando y guardando...'; }
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/' + encodeURIComponent(r.codigo) + '/extender', {
      method: 'PATCH',
      body: JSON.stringify({ nochesAdicionales: noches })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setExtError(d.error || 'No se pudo extender la estadía.');
      return;
    }
    cerrarModalExtender();
    showToast(
      `Estadía extendida +${noches} ${noches === 1 ? 'noche' : 'noches'}. Nueva salida: ${d.nuevaFechaSalida} (+S/ ${Number(d.costoAdicional || 0).toFixed(2)}).`,
      'ok',
      4800
    );
    calCache = null;
    renderReservas();
  } catch (e) {
    if (e.message !== '401') setExtError('Error de conexión al extender la estadía.');
  } finally {
    operacionesEnCurso.delete(lockKey);
    if (btn) { btn.disabled = false; btn.textContent = 'Confirmar extensión'; }
  }
}

function setRmError(msg) {
  const el = document.getElementById('rmError');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('visible', Boolean(msg));
}

function setRmCampoEstado(inputId, errId, msg, ok) {
  const inp = document.getElementById(inputId);
  const err = document.getElementById(errId);
  if (err) err.textContent = msg || '';
  if (inp) {
    inp.classList.remove('input-ok', 'input-err');
    if (msg && !ok) inp.classList.add('input-err');
    else if (!msg && ok === true) inp.classList.add('input-ok');
  }
}

function limpiarErroresReservaManual() {
  setRmError('');
  [
    ['rmTipoDoc', 'errRmTipoDoc'],
    ['rmDoc', 'errRmDoc'],
    ['rmNombre', 'errRmNombre'],
    ['rmTel', 'errRmTel'],
    ['rmCorreo', 'errRmCorreo'],
    ['rmTipo', 'errRmTipo'],
    ['rmHab', 'errRmHab'],
    ['rmEntrada', 'errRmEntrada'],
    ['rmSalida', 'errRmSalida'],
    ['rmHuespedes', 'errRmHuespedes'],
    ['rmMetodo', 'errRmMetodo'],
    ['rmNumOp', 'errRmNumOp']
  ].forEach(([i, e]) => setRmCampoEstado(i, e, '', undefined));
}

function valRmDoc() {
  const tipo = document.getElementById('rmTipoDoc')?.value || 'DNI';
  const val = (document.getElementById('rmDoc')?.value || '').trim();
  const r = validarDocumento(val, tipo);
  setRmCampoEstado('rmDoc', 'errRmDoc', r.error, r.ok);
  return r.ok;
}

function valRmNombre() {
  const tipo = document.getElementById('rmTipoDoc')?.value || 'DNI';
  const val = (document.getElementById('rmNombre')?.value || '').trim();
  const r = validarNombre(val, tipo);
  setRmCampoEstado('rmNombre', 'errRmNombre', r.error, r.ok);
  return r.ok;
}

function valRmTel() {
  const tipo = document.getElementById('rmTipoDoc')?.value || 'DNI';
  const val = (document.getElementById('rmTel')?.value || '').trim();
  const r = validarTelefono(val, tipo, true);
  setRmCampoEstado('rmTel', 'errRmTel', r.error, r.ok);
  return r.ok;
}

function valRmCorreo() {
  const val = (document.getElementById('rmCorreo')?.value || '').trim();
  const r = validarCorreo(val);
  setRmCampoEstado('rmCorreo', 'errRmCorreo', r.error, r.ok);
  return r.ok;
}

function valRmFechas() {
  const en = document.getElementById('rmEntrada')?.value || '';
  const sa = document.getElementById('rmSalida')?.value || '';
  const r = validarRangoFechas(en, sa);
  setRmCampoEstado('rmEntrada', 'errRmEntrada', r.errEntrada, !r.errEntrada);
  setRmCampoEstado('rmSalida', 'errRmSalida', r.errSalida, !r.errSalida);
  return r.ok;
}

function valRmHabitacion() {
  const sel = document.getElementById('rmHab');
  const num = sel?.value || '';
  if (!num) {
    setRmCampoEstado('rmHab', 'errRmHab', '', undefined);
    return true;
  }
  const hab = (habitacionesActuales || []).find(h => String(h.id) === String(num));
  const checkinAhora = Boolean(document.getElementById('rmCheckinAhora')?.checked);
  if (hab && String(hab.estado || '').toLowerCase() === 'mantenimiento') {
    setRmCampoEstado('rmHab', 'errRmHab', `La habitación #${num} está en Mantenimiento. Elija otra habitación.`, false);
    return false;
  }
  if (hab && checkinAhora && String(hab.estado || '').toLowerCase() !== 'libre') {
    setRmCampoEstado('rmHab', 'errRmHab', `La habitación #${num} está ${hab.estado}. Para Check-in inmediato elija una Libre o Asignación automática.`, false);
    return false;
  }
  setRmCampoEstado('rmHab', 'errRmHab', '', true);
  return true;
}

function valRmNumOp() {
  const metodo = document.getElementById('rmMetodo')?.value || 'efectivo';
  const esDigital = metodo === 'yape' || metodo === 'plin' || metodo === 'transferencia' || metodo === 'interbancaria';
  if (!esDigital) {
    setRmCampoEstado('rmNumOp', 'errRmNumOp', '', undefined);
    return true;
  }
  const val = (document.getElementById('rmNumOp')?.value || '').trim();
  const pagoConf = Boolean(document.getElementById('rmPagoConf')?.checked) || Boolean(document.getElementById('rmCheckinAhora')?.checked);
  if (pagoConf && !val) {
    const lbl = metodo === 'transferencia' ? 'Transferencia' : metodo === 'interbancaria' ? 'Interbancaria (CCI)' : metodo.toUpperCase();
    setRmCampoEstado('rmNumOp', 'errRmNumOp', `Ingrese el N° de operación de ${lbl} para confirmar el pago.`, false);
    return false;
  }
  if (!val) {
    setRmCampoEstado('rmNumOp', 'errRmNumOp', '', undefined);
    return true;
  }
  const r = validarNumeroOperacion(val);
  setRmCampoEstado('rmNumOp', 'errRmNumOp', r.error, r.ok);
  return r.ok;
}

function poblarHabitacionesManual() {
  const tipo = document.getElementById('rmTipo')?.value || 'Simple';
  const selHab = document.getElementById('rmHab');
  const selHuesp = document.getElementById('rmHuespedes');
  if (selHuesp) {
    const maxH = tipo === 'Simple' ? 1 : 2;
    selHuesp.innerHTML = Array.from({ length: maxH }, (_, i) => {
      const n = i + 1;
      return `<option value="${n}">${n} ${n === 1 ? 'huésped' : 'huéspedes'}</option>`;
    }).join('');
  }
  if (!selHab) return;
  const lista = (habitacionesActuales || []).filter(h => String(h.tipo || '').toLowerCase() === tipo.toLowerCase());
  const opts = ['<option value="">Asignación automática disponible</option>'];
  lista.forEach(h => {
    const est = h.estado || 'Libre';
    opts.push(`<option value="${escapeHtml(h.id)}">Hab. #${escapeHtml(h.id)} · Piso ${escapeHtml(h.piso || '')} (${escapeHtml(est)})</option>`);
  });
  selHab.innerHTML = opts.join('');
}

function actualizarResumenReservaManual() {
  const tipo = document.getElementById('rmTipo')?.value || 'Simple';
  const en = document.getElementById('rmEntrada')?.value || '';
  const sa = document.getElementById('rmSalida')?.value || '';
  const metodo = document.getElementById('rmMetodo')?.value || 'efectivo';
  const opWrap = document.getElementById('rmOpWrap');
  if (opWrap) opWrap.style.display = (metodo === 'yape' || metodo === 'plin' || metodo === 'transferencia' || metodo === 'interbancaria') ? 'block' : 'none';

  const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const cbCheckin = document.getElementById('rmCheckinAhora');
  const lblCheckin = document.getElementById('rmCheckinLabel');
  const esHoy = en === hoyIso;
  if (cbCheckin) {
    if (!esHoy) cbCheckin.checked = false;
    cbCheckin.disabled = !esHoy;
  }
  if (lblCheckin) lblCheckin.classList.toggle('deshabilitado', !esHoy);

  let noches = 1;
  if (en && sa && sa > en) {
    const d1 = new Date(en + 'T00:00:00');
    const d2 = new Date(sa + 'T00:00:00');
    noches = Math.max(1, Math.round((d2 - d1) / 86400000));
  }
  const tarifa = obtenerTarifaPorTipo(tipo);
  const total = tarifa * noches;
  const det = document.getElementById('rmDetalleCalculo');
  const tot = document.getElementById('rmTotalPrecio');
  const bdg = document.getElementById('rmBadgeResumen');
  if (det) det.textContent = `${noches} ${noches === 1 ? 'noche' : 'noches'} × S/ ${tarifa} (${tipo})`;
  if (tot) tot.textContent = `S/ ${total.toFixed(2)}`;
  const pagoConf = Boolean(document.getElementById('rmPagoConf')?.checked) || Boolean(cbCheckin?.checked);
  if (bdg) {
    bdg.textContent = cbCheckin?.checked ? 'Confirmada + Check-in' : (pagoConf ? 'Confirmada' : 'Pendiente');
    bdg.className = 'estado ' + (pagoConf ? 'Confirmada' : 'Pendiente');
  }
}

export function abrirModalReservaManual() {
  const rol = getRolActual();
  if (rol !== 'SUPERADMIN' && rol !== 'RECEPCION') {
    showToast('Solo Recepción y Administración pueden registrar reservas manuales.', 'warn');
    return;
  }
  rmDocVerificado = false;
  limpiarErroresReservaManual();
  const hoyIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const mananaIso = sumarDiasIso(hoyIso, 1);
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('rmTipoDoc', 'DNI');
  setVal('rmDoc', '');
  setVal('rmNombre', '');
  setVal('rmTel', '');
  setVal('rmCorreo', '');
  setVal('rmTipo', 'Simple');
  setVal('rmEntrada', hoyIso);
  setVal('rmSalida', mananaIso);
  setVal('rmMetodo', 'efectivo');
  setVal('rmNumOp', '');
  const inpEn = document.getElementById('rmEntrada');
  const inpSa = document.getElementById('rmSalida');
  if (inpEn) inpEn.min = hoyIso;
  if (inpSa) inpSa.min = mananaIso;
  const cbPago = document.getElementById('rmPagoConf');
  const cbIn = document.getElementById('rmCheckinAhora');
  if (cbPago) cbPago.checked = true;
  if (cbIn) cbIn.checked = false;

  const btnBuscar = document.getElementById('btnRmBuscarDoc');
  if (btnBuscar) btnBuscar.style.display = 'inline-flex';

  poblarHabitacionesManual();
  actualizarResumenReservaManual();
  document.getElementById('modalReservaManual')?.classList.add('abierto');
  setTimeout(() => document.getElementById('rmDoc')?.focus(), 80);
}

export function cerrarModalReservaManual() {
  limpiarErroresReservaManual();
  document.getElementById('modalReservaManual')?.classList.remove('abierto');
}

export async function buscarDocReservaManual() {
  const tipo = document.getElementById('rmTipoDoc')?.value || 'DNI';
  const doc = (document.getElementById('rmDoc')?.value || '').trim();
  const btn = document.getElementById('btnRmBuscarDoc');
  setRmError('');
  if (tipo !== 'DNI' && tipo !== 'RUC') {
    setRmCampoEstado('rmDoc', 'errRmDoc', 'Para Pasaporte o CE ingrese el nombre manualmente tal como figura en el documento.', false);
    return;
  }
  if (!valRmDoc()) return;

  if (btn) { btn.disabled = true; btn.textContent = '...'; }
  try {
    const data = await consultarDecolectaApi(doc);
    const inpNom = document.getElementById('rmNombre');
    if (inpNom && data.nombreCompleto) {
      inpNom.value = data.nombreCompleto;
      valRmNombre();
    }
    rmDocVerificado = true;
    showToast(`Identidad verificada: ${data.nombreCompleto}`, 'ok', 3200);
  } catch (err) {
    rmDocVerificado = false;
    setRmCampoEstado('rmDoc', 'errRmDoc', err.message || 'No se pudo consultar el documento. Puede ingresar el nombre manualmente.', false);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Buscar'; }
  }
}

export async function confirmarReservaManual() {
  const lockKey = 'manual:create';
  if (operacionesEnCurso.has(lockKey)) return;

  const tipoDocumento = document.getElementById('rmTipoDoc')?.value || 'DNI';
  const dni = (document.getElementById('rmDoc')?.value || '').trim().toUpperCase();
  const nombre = (document.getElementById('rmNombre')?.value || '').trim();
  const telefono = (document.getElementById('rmTel')?.value || '').trim();
  const correo = (document.getElementById('rmCorreo')?.value || '').trim();
  const tipoHabitacion = document.getElementById('rmTipo')?.value || 'Simple';
  const numeroHabitacionPreferida = document.getElementById('rmHab')?.value || '';
  const fechaEntrada = document.getElementById('rmEntrada')?.value || '';
  const fechaSalida = document.getElementById('rmSalida')?.value || '';
  const huespedes = parseInt(document.getElementById('rmHuespedes')?.value || '1', 10) || 1;
  const metodoPago = document.getElementById('rmMetodo')?.value || 'efectivo';
  const numeroOperacion = (document.getElementById('rmNumOp')?.value || '').trim();
  const pagoConfirmado = Boolean(document.getElementById('rmPagoConf')?.checked);
  const checkinInmediato = Boolean(document.getElementById('rmCheckinAhora')?.checked);

  // Validar TODOS los campos en simultáneo para señalar cada campo vacío o inválido
  const okDoc = valRmDoc();
  const okNom = valRmNombre();
  const okTel = valRmTel();
  const okCor = valRmCorreo();
  const okHab = valRmHabitacion();
  const okFec = valRmFechas();
  const okOp = valRmNumOp();

  if (!okDoc || !okNom || !okTel || !okCor || !okHab || !okFec || !okOp) {
    setRmError('Revise los campos marcados en rojo antes de registrar la reserva.');
    const primero = document.querySelector('#modalReservaManual .input-err');
    primero?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    primero?.focus();
    return;
  }

  setRmError('');
  operacionesEnCurso.add(lockKey);
  const btn = document.getElementById('btnConfirmarReservaManual');
  if (btn) { btn.disabled = true; btn.textContent = 'Registrando...'; }

  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/manual', {
      method: 'POST',
      body: JSON.stringify({
        tipoHabitacion,
        nombre,
        dni,
        tipoDocumento,
        documentoVerificado: rmDocVerificado,
        correo: correo || null,
        telefono: telefono || null,
        fechaEntrada,
        fechaSalida,
        metodoPago,
        huespedes,
        numeroHabitacionPreferida: numeroHabitacionPreferida || null,
        pagoConfirmado,
        checkinInmediato,
        numeroOperacion: numeroOperacion || null
      })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setRmError(d.error || 'No se pudo registrar la reserva manual.');
      return;
    }
    const r = d.reserva;
    cerrarModalReservaManual();
    showToast(
      `Reserva ${r.codigo} registrada (Hab. #${r.numeroHabitacion || '—'})${d.checkinInmediato ? ' con Check-in inmediato' : ''}.`,
      'ok',
      4800
    );
    calCache = null;
    sincronizarHabitacionesDesdeServidor();
    renderReservas();
  } catch (e) {
    if (e.message !== '401') setRmError('Error de conexión al registrar la reserva manual.');
  } finally {
    operacionesEnCurso.delete(lockKey);
    if (btn) { btn.disabled = false; btn.textContent = 'Registrar reserva'; }
  }
}

async function enviarAlertaCheckoutAdmin(codigo) {
  const lockKey = 'co:' + codigo;
  if (operacionesEnCurso.has(lockKey)) return;
  const r = reservasCacheAdmin.find(x => x.codigo === codigo);
  const ok = await confirmarAccionModal({
    titulo: 'Enviar aviso de Check-out por correo',
    mensaje: `¿Enviar correo de vencimiento de Check-out para ${r ? r.nombre : codigo} (Hab. ${r?.numeroHabitacion || '—'})?`,
    detalle: 'Se notificará al correo de recepción (con enlace directo de WhatsApp) y se enviará una cortesía al huésped.',
    textoConfirmar: 'Enviar aviso ahora',
    variante: 'warn'
  });
  if (!ok) return;
  operacionesEnCurso.add(lockKey);
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/' + encodeURIComponent(codigo) + '/alerta-checkout', {
      method: 'POST',
      body: JSON.stringify({ incluirHuesped: true })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(d.error || 'No se pudo enviar la alerta por correo.', 'err', 4500);
      return;
    }
    showToast(d.mensaje || 'Aviso de vencimiento de Check-out enviado por correo.', 'ok', 4200);
    renderReservas();
  } catch (e) {
    if (e.message !== '401') showToast('Error de conexión al enviar el aviso.', 'err');
  } finally {
    operacionesEnCurso.delete(lockKey);
  }
}

async function ejecutarAlertasCheckoutLote() {
  const lockKey = 'co:lote';
  if (operacionesEnCurso.has(lockKey)) return;
  operacionesEnCurso.add(lockKey);
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/alertas-checkout/ejecutar', {
      method: 'POST',
      body: JSON.stringify({ incluirHuesped: true })
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(d.error || 'No se pudieron procesar las alertas de Check-out.', 'err', 4000);
      return;
    }
    const n = Number(d.alertasEnviadas || 0);
    showToast(
      n > 0
        ? `Se enviaron ${n} alerta(s) de vencimiento de Check-out al correo de recepción.`
        : 'Todas las habitaciones con Check-out hoy ya habían recibido su alerta de correo.',
      n > 0 ? 'ok' : 'info',
      4500
    );
    renderReservas();
  } catch (e) {
    if (e.message !== '401') showToast('Error de conexión al revisar alertas.', 'err');
  } finally {
    operacionesEnCurso.delete(lockKey);
  }
}

async function accionReservaBackend(codigo, estado, pagoTipo = '', monto = 0) {
  const lockKey = 'res:' + codigo;
  if (operacionesEnCurso.has(lockKey)) return;
  const esCobroEfectivo = estado === 'Confirmada' && pagoTipo === 'efectivo';
  const ok = await confirmarAccionModal({
    titulo: esCobroEfectivo ? `Cobrar S/ ${Number(monto).toFixed(2)} en efectivo` : (estado === 'Confirmada' ? `Confirmar reserva ${codigo}` : `Cancelar reserva ${codigo}`),
    mensaje: esCobroEfectivo
      ? `¿Confirma que cobró S/ ${Number(monto).toFixed(2)} en efectivo en recepción para la reserva ${codigo}?`
      : `¿Desea ${estado === 'Confirmada' ? 'confirmar' : 'cancelar'} la reserva ${codigo}?`,
    detalle: esCobroEfectivo ? 'Se confirmará la reserva y se aprobará el ingreso en Caja.' : (estado === 'Cancelada' ? 'Las fechas quedarán libres nuevamente.' : ''),
    textoConfirmar: esCobroEfectivo ? 'Confirmar cobro' : (estado === 'Confirmada' ? 'Sí, confirmar' : 'Sí, cancelar'),
    variante: estado === 'Cancelada' ? 'danger' : 'ok'
  });
  if (!ok) return;
  operacionesEnCurso.add(lockKey);
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/' + encodeURIComponent(codigo) + '/estado', {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      showToast(d.error || 'No se pudo actualizar la reserva.', res.status === 409 ? 'warn' : 'err', 4500);
      return;
    }
    showToast(esCobroEfectivo
      ? `Cobro de S/ ${Number(monto).toFixed(2)} en efectivo registrado. Reserva ${codigo} CONFIRMADA y lista para Check-in QR.`
      : `Reserva ${codigo} actualizada a ${estado}.`, 'ok', 4200);
  } catch (e) {
  } finally {
    operacionesEnCurso.delete(lockKey);
  }
  calCache = null;
  renderReservas();
}

async function asignarHabitacion(codigo) {
  const lockKey = 'hab:' + codigo;
  if (operacionesEnCurso.has(lockKey)) return;
  const inp = document.getElementById('hab_' + codigo);
  const num = inp ? inp.value.trim() : '';
  if (!num) { showToast('Ingrese el número de habitación (ej. 101, 204, 403).', 'warn'); return; }
  operacionesEnCurso.add(lockKey);
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas/' + encodeURIComponent(codigo) + '/habitacion', {
      method: 'PATCH',
      body: JSON.stringify({ numeroHabitacion: num })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      showToast(d.error || 'No se pudo asignar la habitación.', res.status === 409 ? 'warn' : 'err', 4500);
      return;
    }
    showToast(`Habitación ${num} asignada a ${codigo}.`, 'ok');
  } catch (e) {
    if (e.message !== '401') showToast('No se pudo asignar la habitación.', 'err');
  } finally {
    operacionesEnCurso.delete(lockKey);
  }
  renderReservas();
}

async function eliminarReservaBackend(codigo) {
  const r = reservasCacheAdmin.find(x => x.codigo === codigo);
  const ok = await confirmarAccionModal({
    titulo: `Eliminar reserva ${codigo}`,
    mensaje: `¿Desea eliminar permanentemente la reserva de ${r ? r.nombre : codigo}?`,
    detalle: 'Esta acción eliminará el registro, sus eventos QR y pagos asociados, y liberará la habitación si no tiene otro huésped alojado.',
    textoConfirmar: 'Sí, eliminar',
    variante: 'danger'
  });
  if (!ok) return;
  try {
    await fetchAdmin(API_RESERVAS + '/api/reservas/' + encodeURIComponent(codigo), { method: 'DELETE' });
    showToast(`Reserva ${codigo} eliminada.`, 'ok');
  } catch (e) {}
  calCache = null;
  renderReservas();
}

function renderReservasLocal() {
  const cont = document.getElementById('dashContenido');
  const rs = getReservasLocal();
  if (!rs.length) { cont.innerHTML = '<p style="color:#888">No hay reservas aún (sin conexión al servidor).</p>'; return; }
  const filas = rs.map((r, i) => `
    <tr class="row-${escapeHtml((r.estado || 'pendiente').toLowerCase())}">
      <td data-label="Código"><b>${escapeHtml(r.codigo)}</b></td>
      <td data-label="Huésped"><div class="res-cell-stack"><b>${escapeHtml(r.nombre)}</b><span class="res-sub">DNI: ${escapeHtml(r.dni)}</span></div></td>
      <td data-label="Habitación">${escapeHtml(r.habitacion)}</td>
      <td data-label="Fechas">${escapeHtml(r.llegada)} → ${escapeHtml(r.salida)}</td>
      <td data-label="Noches">${Number(r.noches || 0)}</td>
      <td data-label="Total"><b>S/ ${Number(r.total || 0).toLocaleString('en-US')}</b></td>
      <td data-label="Estado"><span class="estado ${escapeHtml(r.estado)}">${escapeHtml(r.estado)}</span></td>
      <td data-label="Acciones" class="td-acciones"><button class="btn-sm btn-eliminar btn-ico-inline" data-del-local="${i}">${svgIcon('trash')} Eliminar</button></td>
    </tr>`).join('');
  cont.innerHTML = `<div class="tabla-wrap"><table class="tabla tabla-responsive-cards"><thead><tr><th>Código</th><th>Huésped</th><th>Habitación</th><th>Fechas</th><th>Noches</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${filas}</tbody></table></div>`;
  cont.querySelectorAll('[data-del-local]').forEach(b => b.addEventListener('click', () => {
    const arr = getReservasLocal();
    arr.splice(Number(b.dataset.delLocal), 1);
    setReservasLocal(arr);
    renderReservasLocal();
  }));
}

// ── 2. Plano Arquitectónico de Habitaciones (4 Pisos · 20 Habitaciones) ──
async function renderHabitacionesAdmin() {
  document.getElementById('dashTitulo').textContent = 'Plano Arquitectónico · 4 Pisos (20 Habitaciones)';
  document.getElementById('dashContenido').innerHTML = '<div id="adminFloorPlanRoot"></div>';

  adminFloorController = createFloorPlanController({
    containerId: 'adminFloorPlanRoot',
    mode: 'admin',
    onChangeStatus: async (id, nuevoEstado, desdeServidor) => {
      if (desdeServidor) {
        try {
          const res = await fetchAdmin(API_BACKOFFICE + '/api/ocupacion/' + encodeURIComponent(id) + '/estado', {
            method: 'PATCH',
            body: JSON.stringify({ estado: nuevoEstado })
          });
          if (res.ok) showToast(`Habitación ${id} → ${nuevoEstado}`, 'ok', 2200);
        } catch (e) {}
      } else {
        const local = getHabitacionesLocalAdmin();
        const found = local.find(x => String(x.id) === String(id));
        if (found) { found.estado = nuevoEstado; setHabitacionesLocalAdmin(local); }
      }
      renderHabitacionesAdmin();
    }
  });

  try {
    const res = await fetchAdmin(API_BACKOFFICE + '/api/ocupacion');
    if (!res.ok) throw new Error('offline');
    const habs = await res.json();
    adminFloorController.setData(habs, true);
  } catch (e) {
    if (e.message === '401') return;
    adminFloorController.setData(getHabitacionesLocalAdmin(), false);
  }
}

// ── 3. Calendario Moderno & Responsivo (20 habitaciones por piso) ──
function renderCalendario() {
  const hoy = new Date();
  if (!calAnio) { calAnio = hoy.getFullYear(); calMes = hoy.getMonth() + 1; }
  if (!calOpen && habitacionesActuales.length) { calOpen = habitacionesActuales[0].id; }

  document.getElementById('dashTitulo').textContent = tSafe('cal_titulo') || 'Calendario de habitaciones';
  document.getElementById('dashContenido').innerHTML = `
    <div class="cal-toolbar-card">
      <div class="cal-nav-group">
        <button type="button" class="btn-cal-nav" id="btnCalPrev" aria-label="Mes anterior">‹</button>
        <span class="cal-mes-label" id="calMesLabel"></span>
        <button type="button" class="btn-cal-nav" id="btnCalNext" aria-label="Mes siguiente">›</button>
        <button type="button" class="btn-cal-hoy" id="btnCalHoy">Hoy</button>
      </div>
      <div class="cal-floor-pills" id="calFloorPills">
        ${[0, 1, 2, 3, 4].map(p => `<button type="button" class="cal-fpill ${calPisoFiltro === p ? 'activo' : ''}" data-cal-piso="${p}">${p === 0 ? 'Todos' : 'Piso ' + p}</button>`).join('')}
      </div>
      <div class="cal-leyenda">
        <span class="cal-leg-item"><span class="cal-dot cal-libre"></span>${escapeHtml(tSafe('cal_libre'))}</span>
        <span class="cal-leg-item"><span class="cal-dot cal-reservada"></span>${escapeHtml(tSafe('cal_reservada'))}</span>
        <span class="cal-leg-item"><span class="cal-dot cal-mantenimiento"></span>${escapeHtml(tSafe('cal_mantenimiento'))}</span>
      </div>
    </div>

    <div class="cal-workspace">
      <div class="cal-rooms-pane">
        <div class="cal-pane-title">Habitaciones <small id="calRoomsCount"></small></div>
        <div class="cal-badges" id="calBadges"></div>
      </div>
      <div class="cal-panel" id="calPanel">
        <div id="calPanelInner" class="cal-panel-placeholder">Seleccione una habitación para ver su calendario mensual.</div>
      </div>
    </div>`;

  document.getElementById('btnCalPrev')?.addEventListener('click', () => calNav(-1));
  document.getElementById('btnCalNext')?.addEventListener('click', () => calNav(1));
  document.getElementById('btnCalHoy')?.addEventListener('click', calHoy);
  document.querySelectorAll('[data-cal-piso]').forEach(btn => {
    btn.addEventListener('click', () => {
      calPisoFiltro = Number(btn.dataset.calPiso);
      document.querySelectorAll('[data-cal-piso]').forEach(b => b.classList.toggle('activo', Number(b.dataset.calPiso) === calPisoFiltro));
      cargarBadges();
    });
  });

  cargarBadges().then(() => {
    if (calOpen) renderPanelCalendarioHab(calOpen);
  });
}

function calNav(d) {
  calMes += d;
  if (calMes > 12) { calMes = 1; calAnio++; }
  if (calMes < 1) { calMes = 12; calAnio--; }
  calCache = null;
  cargarBadges().then(() => { if (calOpen) renderPanelCalendarioHab(calOpen); });
}

function calHoy() {
  const h = new Date(); calAnio = h.getFullYear(); calMes = h.getMonth() + 1;
  calCache = null;
  cargarBadges().then(() => { if (calOpen) renderPanelCalendarioHab(calOpen); });
}

async function obtenerDatosCalendario() {
  const key = calAnio + '-' + calMes;
  if (calCache && calCacheKey === key) return calCache;
  let datos = {};
  try {
    const res = await fetchWithTimeout(API_RESERVAS + '/api/calendario?anio=' + calAnio + '&mes=' + calMes, {}, 12000);
    if (res.ok) {
      const arr = await res.json();
      arr.forEach(d => { datos[d.habitacion + '_' + d.fecha] = d; });
    }
  } catch (e) {}
  calCache = datos;
  calCacheKey = key;
  return datos;
}

async function cargarBadges() {
  const cont = document.getElementById('calBadges');
  if (!cont) return;
  const ml = document.getElementById('calMesLabel');
  if (ml) ml.textContent = MESES_CAL[calMes - 1] + ' ' + calAnio;

  const numDias = new Date(calAnio, calMes, 0).getDate();
  const datos = await obtenerDatosCalendario();
  const lista = habitacionesActuales.filter(h => calPisoFiltro === 0 || Number(h.piso) === calPisoFiltro);

  const countEl = document.getElementById('calRoomsCount');
  if (countEl) countEl.textContent = `(${lista.length})`;

  cont.innerHTML = lista.map(hab => {
    let ocu = 0;
    for (let d = 1; d <= numDias; d++) {
      const f = `${calAnio}-${String(calMes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (datos[hab.id + '_' + f]?.estado === 'reservada') ocu++;
    }
    const pct = Math.round((ocu / numDias) * 100);
    const catCls = `cat-${(hab.tipo || 'simple').toLowerCase()}`;
    const estadoCl = ocu === 0 ? 'badge-libre' : ocu >= numDias ? 'badge-full' : 'badge-partial';
    return `<button type="button" class="cal-badge ${estadoCl}${calOpen === hab.id ? ' badge-activo' : ''}" data-cal-hab="${escapeHtml(hab.id)}">
      <div class="cal-badge-top">
        <span class="badge-id">${escapeHtml(hab.numero || hab.id)}</span>
        <span class="cal-badge-piso">P${Number(hab.piso || 1)}</span>
      </div>
      <span class="arch-cat-pill ${catCls}">${escapeHtml(hab.tipo)}</span>
      <div class="cal-badge-bar"><span style="width:${pct}%"></span></div>
      <span class="badge-ocu">${ocu}/${numDias} días</span>
    </button>`;
  }).join('');

  cont.querySelectorAll('[data-cal-hab]').forEach(el => el.addEventListener('click', () => abrirCalHab(el.dataset.calHab)));
}

async function abrirCalHab(habId) {
  calOpen = habId;
  await cargarBadges();
  await renderPanelCalendarioHab(habId);
}

async function renderPanelCalendarioHab(habId) {
  const inner = document.getElementById('calPanelInner');
  if (!inner) return;
  const hab = habitacionesActuales.find(h => String(h.id) === String(habId));
  if (!hab) return;

  const numDias = new Date(calAnio, calMes, 0).getDate();
  const hoy = new Date();
  const datos = await obtenerDatosCalendario();
  const primerDow = (new Date(calAnio, calMes - 1, 1).getDay() + 6) % 7;
  const catCls = `cat-${(hab.tipo || 'simple').toLowerCase()}`;

  let calHtml = `
    <div class="panel-hdr">
      <div class="panel-hdr-info">
        <div class="panel-hdr-top">
          <span class="panel-id">Habitación ${escapeHtml(hab.numero || hab.id)}</span>
          <span class="arch-cat-pill ${catCls}">${escapeHtml(hab.tipo)}</span>
        </div>
        <span class="panel-piso">Piso ${Number(hab.piso || 1)} · Ala ${escapeHtml(hab.ala || 'Norte')} · ${escapeHtml(hab.vista || 'Vista Andina')}</span>
      </div>
      <span class="panel-mes-chip">${MESES_CAL[calMes - 1]} ${calAnio}</span>
    </div>
    <div class="mini-cal-header">${DIAS_CAL.map(d => `<span class="mini-cal-dow">${d}</span>`).join('')}</div>
    <div class="mini-cal-dias">`;

  for (let p = 0; p < primerDow; p++) calHtml += '<span class="mini-cal-vacio"></span>';

  let ocu = 0, mant = 0;
  for (let d = 1; d <= numDias; d++) {
    const fecha = `${calAnio}-${String(calMes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dato = datos[hab.id + '_' + fecha];
    const estado = dato ? dato.estado : '';
    const reservaCod = dato && dato.reserva ? dato.reserva : '';
    if (estado === 'reservada') ocu++;
    if (estado === 'mantenimiento') mant++;
    const esHoy = d === hoy.getDate() && calMes === hoy.getMonth() + 1 && calAnio === hoy.getFullYear();
    const cls = ['mini-cal-dia', esHoy ? 'hoy' : '', estado === 'reservada' ? 'reservada' : (estado === 'mantenimiento' ? 'mantenimiento' : 'libre')].filter(Boolean).join(' ');
    const title = estado === 'reservada'
      ? `Reservada (${reservaCod || 'Activa'})`
      : estado === 'mantenimiento'
        ? 'Mantenimiento — clic para liberar'
        : 'Libre — clic para bloquear por mantenimiento';
    calHtml += `<button type="button" class="${cls}" title="${escapeHtml(title)}" data-hab="${escapeHtml(hab.id)}" data-fecha="${fecha}" data-estado="${escapeHtml(estado)}">
      <span>${d}</span>
      ${estado === 'reservada' ? '<i class="cal-cell-dot"></i>' : ''}
    </button>`;
  }
  calHtml += '</div>';

  const libre = numDias - ocu - mant;
  calHtml += `
    <div class="panel-stats">
      <span class="ps-pill ps-libre">● ${libre} libre${libre !== 1 ? 's' : ''}</span>
      <span class="ps-pill ps-ocu">● ${ocu} reservado${ocu !== 1 ? 's' : ''}</span>
      <span class="ps-pill ps-mant">● ${mant} mantenimiento</span>
    </div>
    <p class="panel-hint">Haz clic en cualquier día libre para bloquearlo por mantenimiento o en uno bloqueado para liberarlo.</p>`;

  inner.innerHTML = calHtml;
  inner.querySelectorAll('.mini-cal-dia').forEach(el => el.addEventListener('click', () => toggleMiniCal(el)));
}

async function toggleMiniCal(el) {
  if (el.dataset.estado === 'reservada') {
    showToast('Día ocupado por una reserva activa.', 'info', 2200);
    return;
  }
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/calendario/toggle', {
      method: 'POST',
      body: JSON.stringify({ habitacion: el.dataset.hab, fecha: el.dataset.fecha })
    });
    if (!res.ok) return;
    const r = await res.json();
    calCache = null;
    showToast(r.accion === 'liberada' ? `Día ${el.dataset.fecha} liberado.` : `Día ${el.dataset.fecha} bloqueado (mantenimiento).`, 'ok', 2000);
    await cargarBadges();
    await renderPanelCalendarioHab(el.dataset.hab);
  } catch (e) {}
}

// ── 4. Limpieza del Día ──
async function renderLimpieza() {
  document.getElementById('dashTitulo').textContent = tSafe('limp_titulo');
  const cont = document.getElementById('dashContenido');
  try {
    const [resLimp, resRes] = await Promise.all([
      fetchAdmin(API_BACKOFFICE + '/api/limpieza'),
      fetchAdmin(API_RESERVAS + '/api/reservas')
    ]);
    if (!resLimp.ok) throw new Error('offline');
    const habitaciones = await resLimp.json();
    const rs = resRes.ok ? await resRes.json() : [];
    const confirmadas = rs.filter(r => r.estado === 'Confirmada');
    pintarLimpieza(habitaciones, true, confirmadas);
  } catch (e) {
    if (e.message === '401') return;
    cont.innerHTML = '<div class="qr-alert warn">No se pudo conectar al servidor para cargar la lista de limpieza.</div>';
  }
}

function pintarLimpieza(habitaciones, desdeServidor, confirmadas) {
  const cont = document.getElementById('dashContenido');
  const bloqueadas = habitaciones.filter(h => h.bloqueada || h.estadoFlujo === 'bloqueada' || h.limpieza === 'bloqueada');
  const limpiadas = habitaciones.filter(h => !h.bloqueada && h.limpieza === 'limpiada');
  const enCurso = habitaciones.filter(h => !h.bloqueada && h.estadoFlujo === 'en_curso');
  const pendientes = habitaciones.filter(h => !h.bloqueada && h.limpieza !== 'limpiada' && h.estadoFlujo !== 'en_curso');
  const habilitadas = pendientes.length + enCurso.length + limpiadas.length;
  const pct = habilitadas ? Math.round((limpiadas.length / habilitadas) * 100) : 100;

  const porPiso = {};
  habitaciones.forEach(h => { (porPiso[h.piso] = porPiso[h.piso] || []).push(h); });

  const bloquesPiso = Object.keys(porPiso).sort().map(piso => {
    const filas = porPiso[piso].sort((a, b) => a.numero - b.numero).map(h => {
      const esBloqueada = Boolean(h.bloqueada || h.estadoFlujo === 'bloqueada' || h.limpieza === 'bloqueada');
      const esLimpiada = !esBloqueada && h.limpieza === 'limpiada';
      const flujo = esBloqueada ? 'bloqueada' : (h.estadoFlujo || (esLimpiada ? 'completada' : 'pendiente'));

      if (esBloqueada) {
        return `
        <div class="limp-card bloqueada" data-limp-filtro="bloqueada">
          <div class="limp-card-top">
            <span class="btn-ico-inline">${svgIcon('lock')} <b>Hab. ${Number(h.numero)}</b></span>
            <span class="limp-badge locked">Ocupada</span>
          </div>
          <div class="limp-meta">${escapeHtml(h.tipo)} · ${escapeHtml(h.huespedActual || 'Huésped en habitación')}</div>
          <div class="limp-lock-note">Limpieza bloqueada hasta registrar el Check-out.</div>
          <div class="limp-actions">
            <button type="button" class="btn-sm btn-eliminar btn-ico-inline" disabled style="opacity:.65;cursor:not-allowed;width:100%;">${svgIcon('lock')} Esperando Check-out</button>
          </div>
        </div>`;
      }

      const cardCls = esLimpiada ? 'limpiada' : (flujo === 'en_curso' ? 'en-curso' : 'pendiente');
      const badgeHtml = esLimpiada
        ? `<span class="limp-badge ok btn-ico-inline">${svgIcon('check')} Limpia</span>`
        : flujo === 'en_curso'
          ? `<span class="limp-badge progress btn-ico-inline">${svgIcon('sparkles')} En curso</span>`
          : `<span class="limp-badge pend btn-ico-inline">${svgIcon('clock')} Pendiente</span>`;

      const btnFlujo = flujo === 'pendiente'
        ? `<button type="button" class="btn-sm btn-confirmar btn-ico-inline" data-limp-iniciar="${Number(h.numero)}">${svgIcon('sparkles')} Iniciar</button>`
        : flujo === 'en_curso'
          ? `<button type="button" class="btn-sm btn-confirmar btn-ico-inline" data-limp-completar="${Number(h.numero)}">${svgIcon('check')} Completar y Liberar</button>`
          : `<span class="flujo-completada btn-ico-inline">${svgIcon('checkCircle')} Lista (Libre)</span>`;

      return `
      <div class="limp-card ${cardCls}" data-limp-filtro="${escapeHtml(flujo)}">
        <div class="limp-card-top">
          <span><b>Hab. ${Number(h.numero)}</b> · ${escapeHtml(h.tipo)}</span>
          ${badgeHtml}
        </div>
        <div class="limp-meta">
          ${escapeHtml(h.estado)} ${h.horaInicio ? `· ${escapeHtml(h.horaInicio)}${h.horaFin ? ' → ' + escapeHtml(h.horaFin) : ''}` : '· Post Check-out'}
        </div>
        <div class="limp-actions">
          ${btnFlujo}
          <label class="limp-check-lbl" title="Marcar como limpiada">
            <input type="checkbox" ${esLimpiada ? 'checked' : ''} data-limp-check="${Number(h.numero)}">
          </label>
        </div>
      </div>`;
    }).join('');
    return `<div class="limp-piso" style="margin-top:18px;"><h3 style="margin-bottom:10px;">Piso ${escapeHtml(piso)}</h3><div class="limp-grid">${filas}</div></div>`;
  }).join('');

  const vacioHtml = !habitaciones.length
    ? `<div class="arch-empty" style="margin-top:16px;">No hay habitaciones ocupadas ni pendientes de limpieza en este momento.<br><small>Cuando un huésped realice Check-out, su habitación aparecerá aquí automáticamente como <b>Pendiente</b>.</small></div>`
    : bloquesPiso;

  cont.innerHTML = `
    <div class="tarjetas-kpi">
      <div class="kpi"><div class="num">${pendientes.length}</div><div class="lbl">Pendientes (Post Check-out)</div></div>
      <div class="kpi"><div class="num">${enCurso.length}</div><div class="lbl">En limpieza ahora</div></div>
      <div class="kpi"><div class="num">${bloqueadas.length}</div><div class="lbl">Bloqueadas (Ocupadas)</div></div>
      <div class="kpi"><div class="num">${limpiadas.length} <small>(${pct}%)</small></div><div class="lbl">Limpiadas hoy</div></div>
    </div>
    <div class="mon-toolbar-card">
      <div class="mon-pill-group" id="limpFiltroPills">
        <button type="button" class="mon-pill activo" data-lf="">Todas (${habitaciones.length})</button>
        <button type="button" class="mon-pill" data-lf="pendiente">Pendientes (${pendientes.length})</button>
        <button type="button" class="mon-pill" data-lf="en_curso">En curso (${enCurso.length})</button>
        <button type="button" class="mon-pill" data-lf="bloqueada">Bloqueadas (${bloqueadas.length})</button>
        <button type="button" class="mon-pill" data-lf="completada">Limpiadas (${limpiadas.length})</button>
      </div>
      <div class="mon-toolbar-actions">
        <button class="btn-sm btn-confirmar btn-ico-inline" id="btnImprimirLimp">${svgIcon('printer')} Imprimir lista</button>
      </div>
    </div>
    ${confirmadas.length ? `<p class="res-sub" style="margin:0 0 8px 4px;">Reservas confirmadas activas: <b>${confirmadas.length}</b> · Las habitaciones ocupadas permanecen bloqueadas hasta que el huésped haga Check-out.</p>` : ''}
    ${vacioHtml}`;

  document.getElementById('btnImprimirLimp')?.addEventListener('click', () => window.print());
  document.querySelectorAll('#limpFiltroPills .mon-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const f = pill.dataset.lf || '';
      document.querySelectorAll('#limpFiltroPills .mon-pill').forEach(p => p.classList.toggle('activo', p === pill));
      cont.querySelectorAll('.limp-card').forEach(card => {
        card.style.display = !f || card.dataset.limpFiltro === f ? '' : 'none';
      });
      cont.querySelectorAll('.limp-piso').forEach(sec => {
        const visibles = sec.querySelectorAll('.limp-card:not([style*="display: none"])').length;
        sec.style.display = visibles ? '' : 'none';
      });
    });
  });
  cont.querySelectorAll('[data-limp-iniciar]').forEach(b => b.addEventListener('click', () => actualizarLimpieza(b.dataset.limpIniciar, { estadoFlujo: 'en_curso' })));
  cont.querySelectorAll('[data-limp-completar]').forEach(b => b.addEventListener('click', () => actualizarLimpieza(b.dataset.limpCompletar, { limpiada: true, estadoFlujo: 'completada' })));
  cont.querySelectorAll('[data-limp-check]').forEach(cb => cb.addEventListener('change', () => actualizarLimpieza(cb.dataset.limpCheck, { limpiada: cb.checked, estadoFlujo: cb.checked ? 'completada' : 'pendiente' })));
}

async function actualizarLimpieza(numero, payload) {
  try {
    const res = await fetchAdmin(API_BACKOFFICE + '/api/limpieza/' + numero + '/estado', {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'No se pudo actualizar la limpieza de esta habitación.', 'warn', 4200);
      return;
    }
    if (payload.estadoFlujo === 'en_curso') showToast(`Limpieza iniciada en habitación ${numero}.`, 'info', 2200);
    else if (payload.limpiada || payload.estadoFlujo === 'completada') showToast(`Habitación ${numero} limpiada y liberada.`, 'ok', 2600);
  } catch (e) {}
  renderLimpieza();
}

// ── 5. Caja e Ingresos ──
async function renderCaja() {
  document.getElementById('dashTitulo').textContent = 'Control de caja e ingresos';
  const cont = document.getElementById('dashContenido');
  let rs;
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/reservas');
    if (!res.ok) throw new Error('offline');
    rs = await res.json();
  } catch (e) {
    if (e.message === '401') return;
    rs = getReservasLocal();
  }
  const confirmadas = rs.filter(r => r.estado === 'Confirmada');
  const pendientes = rs.filter(r => r.estado === 'Pendiente');
  const canceladas = rs.filter(r => r.estado === 'Cancelada');
  const ingConf = confirmadas.reduce((s, r) => s + Number(r.total || 0), 0);
  const ingPend = pendientes.reduce((s, r) => s + Number(r.total || 0), 0);
  cont.innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:14px;">
      <button type="button" class="btn btn-primario btn-ico-inline" id="btnExportarExcelCaja">${svgIcon('excel')} Descargar Reporte Excel Ejecutivo (.xlsx)</button>
    </div>
    <div class="tarjetas-kpi">
      <div class="kpi"><div class="num">S/ ${Number(ingConf + ingPend).toLocaleString('en-US')}</div><div class="lbl">Proyectado (confirmadas + pendientes)</div></div>
      <div class="kpi"><div class="num">S/ ${Number(ingConf).toLocaleString('en-US')}</div><div class="lbl">Ingresos confirmados</div></div>
      <div class="kpi"><div class="num">${rs.length}</div><div class="lbl">Reservas totales</div></div>
    </div>
    <div class="tarjetas-kpi">
      <div class="kpi"><div class="num">${pendientes.length}</div><div class="lbl">Pendientes</div></div>
      <div class="kpi"><div class="num">${confirmadas.length}</div><div class="lbl">Confirmadas</div></div>
      <div class="kpi"><div class="num">${canceladas.length}</div><div class="lbl">Canceladas</div></div>
    </div>`;
  document.getElementById('btnExportarExcelCaja')?.addEventListener('click', e => exportarReporteExcelProfesional(e.currentTarget));
}

// ── 6. Gestión de Tarifas ──
function renderTarifas() {
  document.getElementById('dashTitulo').textContent = 'Gestión de tarifas';
  const cur = JSON.parse(localStorage.getItem('tampur_tarifas') || JSON.stringify(TARIFAS));
  document.getElementById('dashContenido').innerHTML = `
    <div class="formulario" style="max-width:440px">
      <p style="color:var(--gris);font-size:.9rem;margin-bottom:16px">Configure el precio por noche para cada categoría (aplica a los 4 pisos).</p>
      <div class="campo-form"><label>Habitación Simple (S/ por noche)</label><input type="number" id="tSimple" value="${Number(cur.simple)}" min="0" step="1"></div>
      <div class="campo-form"><label>Habitación Matrimonial (S/ por noche)</label><input type="number" id="tMatrimonial" value="${Number(cur.matrimonial)}" min="0" step="1"></div>
      <div class="campo-form"><label>Habitación Queen (S/ por noche)</label><input type="number" id="tQueen" value="${Number(cur.queen)}" min="0" step="1"></div>
      <div class="campo-form"><label>Habitación King (S/ por noche)</label><input type="number" id="tKing" value="${Number(cur.king)}" min="0" step="1"></div>
      <button class="btn btn-primario" id="btnGuardarTarifas">Guardar tarifas</button>
    </div>`;
  document.getElementById('btnGuardarTarifas')?.addEventListener('click', guardarTarifas);
}

async function guardarTarifas() {
  const s = +document.getElementById('tSimple').value;
  const m = +document.getElementById('tMatrimonial').value;
  const q = +document.getElementById('tQueen').value;
  const k = +document.getElementById('tKing').value;
  if ([s, m, q, k].some(v => isNaN(v) || v < 0)) {
    showToast('Ingrese valores numéricos válidos.', 'warn');
    return;
  }
  const nuevas = { simple: s, matrimonial: m, queen: q, king: k };
  localStorage.setItem('tampur_tarifas', JSON.stringify(nuevas));
  Object.assign(TARIFAS, nuevas);
  try {
    await fetchAdmin(API_RESERVAS + '/api/admin/precios', {
      method: 'PATCH',
      body: JSON.stringify({ Simple: s, Matrimonial: m, Queen: q, King: k })
    });
    await sincronizarHabitacionesDesdeServidor(true);
  } catch (e) {}
  cargarTarifasLocales();
  showToast('Tarifas actualizadas en los 4 pisos.', 'ok');
}

export function initAdminListeners() {
  setOnUnauthorized(msg => {
    cerrarAdmin();
    document.getElementById('adminLogin')?.classList.add('abierto');
    showAdminError(msg);
  });
  ['aUsuario', 'aClave'].forEach(id => {
    document.getElementById(id)?.addEventListener('keydown', e => { if (e.key === 'Enter') loginAdmin(); });
  });
  document.getElementById('vlbStage')?.addEventListener('click', e => {
    if (e.target && e.target.id === 'vlbStage') cerrarLightboxVoucher();
  });
  document.getElementById('vlbImg')?.addEventListener('click', () => {
    vlbZoom = vlbZoom > 1.2 ? 1 : 1.8;
    aplicarTransformLightbox();
  });

  // Listeners del modal Extender Estadía
  document.querySelectorAll('#extQuickPills .ext-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById('extNoches');
      if (inp) inp.value = btn.dataset.extN || '1';
      setExtError('');
      actualizarVistaExtender();
    });
  });
  document.getElementById('extBtnMenos')?.addEventListener('click', () => {
    const inp = document.getElementById('extNoches');
    if (!inp) return;
    inp.value = String(Math.max(1, (parseInt(inp.value || '1', 10) || 1) - 1));
    setExtError('');
    actualizarVistaExtender();
  });
  document.getElementById('extBtnMas')?.addEventListener('click', () => {
    const inp = document.getElementById('extNoches');
    if (!inp) return;
    inp.value = String(Math.min(30, (parseInt(inp.value || '1', 10) || 1) + 1));
    setExtError('');
    actualizarVistaExtender();
  });
  document.getElementById('extNoches')?.addEventListener('input', () => {
    setExtError('');
    actualizarVistaExtender();
  });

  // Listeners del modal Reserva Manual (Recepción / Superadmin)
  document.getElementById('rmTipoDoc')?.addEventListener('change', e => {
    rmDocVerificado = false;
    const t = e.target.value;
    const btnBuscar = document.getElementById('btnRmBuscarDoc');
    if (btnBuscar) btnBuscar.style.display = (t === 'DNI' || t === 'RUC') ? 'inline-flex' : 'none';
    const inp = document.getElementById('rmDoc');
    if (inp) {
      inp.placeholder = t === 'DNI' ? 'Ej: 75370571' : t === 'RUC' ? 'Ej: 20600585607' : t === 'CE' ? 'Ej: 001234567' : 'Ej: PA1234567';
    }
    if ((inp?.value || '').trim()) valRmDoc();
    else setRmCampoEstado('rmDoc', 'errRmDoc', '', undefined);
    if ((document.getElementById('rmTel')?.value || '').trim()) valRmTel();
    setRmError('');
  });
  document.getElementById('rmDoc')?.addEventListener('input', () => { rmDocVerificado = false; setRmError(''); });
  document.getElementById('rmDoc')?.addEventListener('blur', valRmDoc);
  document.getElementById('rmNombre')?.addEventListener('blur', valRmNombre);
  document.getElementById('rmTel')?.addEventListener('blur', valRmTel);
  document.getElementById('rmCorreo')?.addEventListener('blur', valRmCorreo);
  document.getElementById('rmNumOp')?.addEventListener('blur', valRmNumOp);
  document.getElementById('rmHab')?.addEventListener('change', valRmHabitacion);
  document.getElementById('rmTipo')?.addEventListener('change', () => {
    poblarHabitacionesManual();
    actualizarResumenReservaManual();
    valRmHabitacion();
  });
  document.getElementById('rmEntrada')?.addEventListener('change', e => {
    const en = e.target.value;
    const inpSa = document.getElementById('rmSalida');
    if (en && inpSa) {
      const sig = sumarDiasIso(en, 1);
      inpSa.min = sig;
      if (!inpSa.value || inpSa.value <= en) inpSa.value = sig;
    }
    actualizarResumenReservaManual();
    valRmFechas();
    valRmHabitacion();
  });
  ['rmSalida', 'rmMetodo', 'rmPagoConf', 'rmCheckinAhora'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', () => {
      if (id === 'rmCheckinAhora' && document.getElementById('rmCheckinAhora')?.checked) {
        const cbP = document.getElementById('rmPagoConf');
        if (cbP) cbP.checked = true;
      }
      actualizarResumenReservaManual();
      if (id === 'rmSalida') valRmFechas();
      if (id === 'rmCheckinAhora') valRmHabitacion();
      if (id === 'rmMetodo' || id === 'rmPagoConf' || id === 'rmCheckinAhora') valRmNumOp();
    });
  });
}
