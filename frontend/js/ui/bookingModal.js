// SRP: Flujo de Reserva Pública (Decolecta DNI/RUC, habitación preferida del plano, Yape/Plin, Pase QR).

import { API_RESERVAS, API_PAGOS, fetchWithTimeout } from '../core/apiClient.js';
import { escapeHtml, parseFechaLocal, formatearFechaHora, construirQrPayload, badgeEstadoEstadia, showToast } from '../core/utils.js';
import { TARIFAS, monedaActual, formatearPrecio } from '../services/hotelCatalog.js';
import { consultarDecolectaApi } from '../services/decolectaService.js';
import { renderQrSvg, descargarPaseQrPng, copiarEnlacePase, compartirPaseWhatsapp } from '../services/qrPassService.js';

let tarifaActual = 60;
let habitacionActual = 'Habitación Simple';
let habitacionPreferida = null;
let idempotencyKey = null;
let reservaEnProceso = false;
let totalActual = 0;
let ultimoPaseConfirmado = null;
let paseVisorActual = null;
let docVerificadoState = { verificado: false, tipoDocumento: 'DNI', numero: '', nombre: '' };
let decolectaEnCurso = false;
let voucherImagenDataUrl = null;

function tSafe(k) {
  return typeof window.t === 'function' ? window.t(k) : k;
}

function nuevaIdempotencyKey() {
  return crypto.randomUUID ? crypto.randomUUID() : 'idk-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}

export function refrescarTotal() {
  const rTot = document.getElementById('rTotal');
  if (rTot) rTot.textContent = 'S/ ' + Number(totalActual).toLocaleString('en-US');
  const conv = document.getElementById('rTotalConv');
  if (conv) conv.textContent = monedaActual !== 'PEN' && totalActual > 0 ? '≈ ' + formatearPrecio(totalActual) : '';
}

function setDocStatus(texto, tipo) {
  const el = document.getElementById('rDocStatus');
  if (!el) return;
  el.textContent = texto || '';
  el.className = 'doc-status-badge' + (tipo ? ' ' + tipo : '');
}

function setError(id, msg, ok) {
  const el = document.getElementById(id);
  const directMap = {
    errDni: 'rDni',
    errEntrada: 'rEntrada',
    errSalida: 'rSalida',
    errNombre: 'rNombre',
    errCorreo: 'rCorreo',
    errTelefono: 'rTelefono',
    errOperacion: 'rOperacion',
    errPCodigo: 'pCodigo',
    errPDni: 'pDni'
  };
  const inp = directMap[id] ? document.getElementById(directMap[id]) : (el ? el.previousElementSibling : null);
  const visualInp = (inp && inp._flatpickr && inp._flatpickr.altInput) ? inp._flatpickr.altInput : inp;
  if (el) el.textContent = msg || '';
  if (visualInp && visualInp.classList) {
    visualInp.classList.remove('input-ok', 'input-err');
    if (msg && !ok) visualInp.classList.add('input-err');
    else if (!msg && ok !== undefined) visualInp.classList.add('input-ok');
  }
}

function setFormSummary(msg) {
  const el = document.getElementById('rFormSummary');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('visible', Boolean(msg));
}

function getTipoDocSeleccionado() {
  return (document.getElementById('rTipoDoc')?.value || 'DNI').toUpperCase();
}

export function actualizarTipoDocumento() {
  const tipo = getTipoDocSeleccionado();
  const lbl = document.getElementById('lblDocNumero');
  const inp = document.getElementById('rDni');
  const inpNom = document.getElementById('rNombre');
  const btn = document.getElementById('btnBuscarDoc');
  const tip = document.getElementById('rExtranjeroTip');
  const tipTxt = document.getElementById('rExtranjeroTipTxt');

  docVerificadoState = { verificado: false, tipoDocumento: tipo, numero: '', nombre: '' };
  setDocStatus('', '');
  setError('errDni', '');

  if (tipo === 'DNI') {
    if (lbl) lbl.textContent = 'Número de DNI (Perú)';
    if (inp) { inp.placeholder = '8 dígitos (ej. 46027897)'; inp.maxLength = 8; }
    if (inpNom) inpNom.placeholder = 'Se autocompleta con RENIEC';
    if (btn) btn.style.display = 'inline-flex';
    if (tip) tip.style.display = 'none';
  } else if (tipo === 'RUC') {
    if (lbl) lbl.textContent = 'Número de RUC (Perú)';
    if (inp) { inp.placeholder = '11 dígitos (ej. 20123456789)'; inp.maxLength = 11; }
    if (inpNom) inpNom.placeholder = 'Razón social (autocompleta SUNAT)';
    if (btn) btn.style.display = 'inline-flex';
    if (tip) tip.style.display = 'none';
  } else if (tipo === 'PASAPORTE') {
    if (lbl) lbl.textContent = 'N° de Pasaporte (Extranjero)';
    if (inp) { inp.placeholder = 'Ej: AB1234567 (6–15 caracteres)'; inp.maxLength = 15; }
    if (inpNom) inpNom.placeholder = 'Nombre completo según su pasaporte';
    if (btn) btn.style.display = 'none';
    if (tip) tip.style.display = 'flex';
    if (tipTxt) tipTxt.textContent = 'Huésped extranjero: ingrese su N° de Pasaporte y escriba su nombre completo tal como figura en su documento. No requiere consulta RENIEC.';
  } else {
    if (lbl) lbl.textContent = 'Carnet de Extranjería (CE)';
    if (inp) { inp.placeholder = 'Ej: 001234567 (8–12 caracteres)'; inp.maxLength = 12; }
    if (inpNom) inpNom.placeholder = 'Nombre completo según su CE';
    if (btn) btn.style.display = 'none';
    if (tip) tip.style.display = 'flex';
    if (tipTxt) tipTxt.textContent = 'Residente extranjero: ingrese su Carnet de Extranjería (CE) y su nombre completo. No requiere consulta RENIEC.';
  }
}

function valNombre(v) {
  v = (v || '').trim();
  if (!v) { setError('errNombre', 'Ingrese su nombre completo o razón social.'); return false; }
  if (v.length < 3) { setError('errNombre', 'El nombre debe tener al menos 3 caracteres.'); return false; }
  if (!/^[a-záéíóúñü0-9\s.,&'\-]+$/i.test(v)) { setError('errNombre', 'Contiene caracteres no permitidos.'); return false; }
  setError('errNombre', '', true);
  return true;
}

function valDni(v) {
  v = (v || '').trim();
  const tipo = getTipoDocSeleccionado();
  if (!v) {
    const mapa = {
      DNI: 'Ingrese su DNI peruano de 8 dígitos.',
      RUC: 'Ingrese su RUC de 11 dígitos.',
      PASAPORTE: 'Ingrese su número de Pasaporte.',
      CE: 'Ingrese su Carnet de Extranjería (CE).'
    };
    setError('errDni', mapa[tipo] || 'Ingrese su documento de identidad.');
    return false;
  }
  if (tipo === 'DNI' && !/^\d{8}$/.test(v)) {
    setError('errDni', 'El DNI peruano debe tener exactamente 8 dígitos numéricos.');
    return false;
  }
  if (tipo === 'RUC' && !/^(10|15|17|20)\d{9}$/.test(v)) {
    setError('errDni', 'El RUC debe tener 11 dígitos (empezar en 10, 15, 17 o 20).');
    return false;
  }
  if (tipo === 'CE' && !/^[A-Za-z0-9]{8,12}$/.test(v)) {
    setError('errDni', 'El Carnet de Extranjería (CE) debe tener entre 8 y 12 caracteres alfanuméricos.');
    return false;
  }
  if (tipo === 'PASAPORTE' && !/^[A-Za-z0-9\-]{6,15}$/.test(v)) {
    setError('errDni', 'El Pasaporte debe tener entre 6 y 15 caracteres (letras, números o guion).');
    return false;
  }
  setError('errDni', '', true);
  return true;
}

function valCorreo(v) {
  v = (v || '').trim();
  if (!v) { setError('errCorreo', 'Ingrese su correo electrónico para recibir su Pase QR.'); return false; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { setError('errCorreo', 'Ingrese un correo válido (ej. nombre@correo.com).'); return false; }
  setError('errCorreo', '', true);
  return true;
}

function valTelefono(v) {
  v = (v || '').trim();
  if (!v) { setError('errTelefono', ''); return true; }
  const limpio = v.replace(/[\s\-()]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(limpio)) {
    setError('errTelefono', 'Teléfono inválido. Ej: 943 000 000 o +56 9 1234 5678.');
    return false;
  }
  setError('errTelefono', '', true);
  return true;
}

function valOperacion(v) {
  v = (v || '').trim();
  if (!v) { setError('errOperacion', ''); return true; }
  if (!/^[A-Za-z0-9\-]{4,32}$/.test(v)) {
    setError('errOperacion', 'El N° de operación debe tener al menos 4 caracteres alfanuméricos.');
    return false;
  }
  setError('errOperacion', '', true);
  return true;
}

function valFechas() {
  const en = document.getElementById('rEntrada').value;
  const sa = document.getElementById('rSalida').value;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const dEn = parseFechaLocal(en);
  const dSa = parseFechaLocal(sa);
  let ok = true;
  if (!dEn) { setError('errEntrada', 'Seleccione la fecha de llegada.'); ok = false; }
  else if (dEn < hoy) { setError('errEntrada', 'La fecha de llegada no puede ser anterior a hoy.'); ok = false; }
  else setError('errEntrada', '', true);

  if (!dSa) { setError('errSalida', 'Seleccione la fecha de salida.'); ok = false; }
  else if (dEn && dSa <= dEn) { setError('errSalida', 'La salida debe ser posterior a la llegada.'); ok = false; }
  else if (dEn && Math.round((dSa - dEn) / 86400000) > 90) { setError('errSalida', 'La estadía máxima por reserva web es de 90 noches.'); ok = false; }
  else setError('errSalida', '', true);
  return ok;
}

function valVoucher() {
  const metodo = document.getElementById('rMetodo').value;
  const voucher = document.getElementById('rVoucher').files[0];
  if (metodo === 'yape' || metodo === 'plin') {
    if (!voucher) { setError('errVoucher', 'Adjunte la captura del comprobante de pago para continuar.'); return false; }
    if (!voucher.type || !voucher.type.startsWith('image/')) { setError('errVoucher', 'El archivo debe ser una imagen (JPG, PNG o WEBP).'); return false; }
    if (voucher.size > 10 * 1024 * 1024) { setError('errVoucher', 'La imagen supera los 10 MB. Suba una captura más ligera.'); return false; }
    setError('errVoucher', '', true);
    return true;
  }
  setError('errVoucher', '');
  return true;
}

export async function consultarDecolectaReserva(silencioso = false) {
  if (decolectaEnCurso) return;
  const tipo = getTipoDocSeleccionado();
  if (tipo === 'PASAPORTE' || tipo === 'CE') {
    if (!silencioso) setDocStatus('Para extranjeros (Pasaporte / CE), escriba su nombre directamente.', 'ok');
    return;
  }
  const inpDni = document.getElementById('rDni');
  const inpNombre = document.getElementById('rNombre');
  const btn = document.getElementById('btnBuscarDoc');
  if (!inpDni) return;

  const soloDigitos = inpDni.value.trim().replace(/\D/g, '');
  if ((tipo === 'DNI' && soloDigitos.length !== 8) || (tipo === 'RUC' && soloDigitos.length !== 11)) {
    if (!silencioso) {
      setDocStatus(tipo === 'RUC' ? 'Ingrese 11 dígitos de RUC para consultar SUNAT.' : 'Ingrese 8 dígitos de DNI para consultar RENIEC.', 'warn');
    }
    return;
  }
  if (docVerificadoState.verificado && docVerificadoState.numero === soloDigitos && inpNombre.value.trim()) {
    return;
  }

  decolectaEnCurso = true;
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="doc-spinner"></span>'; }
  setDocStatus('Consultando Decolecta...', 'loading');

  try {
    const data = await consultarDecolectaApi(soloDigitos);
    docVerificadoState = {
      verificado: true,
      tipoDocumento: data.tipoDocumento || (soloDigitos.length === 11 ? 'RUC' : 'DNI'),
      numero: soloDigitos,
      nombre: data.nombreCompleto
    };
    if (inpNombre) {
      inpNombre.value = data.nombreCompleto;
      valNombre(inpNombre.value);
    }
    valDni(inpDni.value);
    const extraRuc = data.tipoDocumento === 'RUC' && data.estado
      ? ` · ${data.estado}${data.condicion ? ' / ' + data.condicion : ''}`
      : '';
    setDocStatus(`✓ Verificado ${data.tipoDocumento === 'RUC' ? 'SUNAT' : 'RENIEC'}${extraRuc}`, 'ok');
    showToast(`Identidad verificada: ${data.nombreCompleto}`, 'ok', 2800);
  } catch (err) {
    docVerificadoState = { verificado: false, tipoDocumento: 'DNI', numero: '', nombre: '' };
    setDocStatus(err.message || 'No se pudo verificar el documento.', 'err');
  } finally {
    decolectaEnCurso = false;
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<span class="doc-btn-txt">${escapeHtml(tSafe('reserva_buscar_doc'))}</span>`;
    }
  }
}

export function abrirReserva(nombre, key, roomPref = null) {
  const modal = document.getElementById('modalReserva');
  if (!modal) return;
  document.getElementById('cajaFormulario').style.display = 'block';
  const cajaExito = document.getElementById('cajaExito');
  if (cajaExito) cajaExito.style.display = 'none';

  habitacionActual = nombre;
  habitacionPreferida = roomPref;
  tarifaActual = (roomPref && roomPref.precioNoche) ? Number(roomPref.precioNoche) : (TARIFAS[key] || 60);
  idempotencyKey = nuevaIdempotencyKey();
  reservaEnProceso = false;
  voucherImagenDataUrl = null;
  docVerificadoState = { verificado: false, tipoDocumento: 'DNI', numero: '', nombre: '' };
  setDocStatus('', '');
  setFormSummary('');
  ['errEntrada', 'errSalida', 'errDni', 'errNombre', 'errCorreo', 'errTelefono', 'errOperacion', 'errVoucher'].forEach(id => setError(id, ''));
  const selTipo = document.getElementById('rTipoDoc');
  if (selTipo) selTipo.value = 'DNI';
  actualizarTipoDocumento();
  const inpOp = document.getElementById('rOperacion');
  if (inpOp) inpOp.value = '';
  const inpV = document.getElementById('rVoucher');
  if (inpV) inpV.value = '';
  const prev = document.getElementById('voucherPreview');
  if (prev) { prev.style.display = 'none'; prev.src = ''; }
  const vNom = document.getElementById('voucherNombre');
  if (vNom) vNom.textContent = 'No seleccionado';

  const btnConf = document.getElementById('btnConfirmarReserva');
  if (btnConf) { btnConf.disabled = false; btnConf.textContent = tSafe('reserva_confirmar'); }

  document.getElementById('rTitulo').textContent = roomPref
    ? `${nombre} · Hab. ${roomPref.numero || roomPref.id}`
    : nombre;
  document.getElementById('rSubtitulo').textContent = roomPref
    ? `Piso ${roomPref.piso} · Ala ${roomPref.ala} · ${roomPref.vista} (${roomPref.areaM2} m²)`
    : tSafe('reserva_subtitle');

  const bEntrada = document.getElementById('entrada')?.value;
  const bSalida = document.getElementById('salida')?.value;
  const rE = document.getElementById('rEntrada');
  const rS = document.getElementById('rSalida');
  if (bEntrada) { if (rE._flatpickr) rE._flatpickr.setDate(bEntrada); else rE.value = bEntrada; }
  if (bSalida) { if (rS._flatpickr) rS._flatpickr.setDate(bSalida); else rS.value = bSalida; }

  document.getElementById('rDetalle').textContent = 'Seleccione fechas';
  document.getElementById('rTotal').textContent = 'S/ 0';
  const conv0 = document.getElementById('rTotalConv');
  if (conv0) conv0.textContent = '';
  totalActual = 0;

  const maxH = key === 'simple' ? 1 : 2;
  const sel = document.getElementById('rHuespedes');
  if (sel) {
    sel.innerHTML = '';
    for (let i = 1; i <= maxH; i++) {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = i === 1
        ? (window.idiomaActual === 'EN' ? '1 guest' : '1 huésped')
        : (i + ' ' + (window.idiomaActual === 'EN' ? 'guests' : 'huéspedes'));
      sel.appendChild(opt);
    }
  }
  modal.classList.add('abierto');
  calcular();
  actualizarMetodoPago();
}

export function cerrarModal() {
  document.getElementById('modalReserva')?.classList.remove('abierto');
}

function calcular() {
  const en = document.getElementById('rEntrada')?.value;
  const sa = document.getElementById('rSalida')?.value;
  if (en && sa) {
    const d1 = parseFechaLocal(en);
    const d2 = parseFechaLocal(sa);
    const noches = d1 && d2 ? Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) : 0;
    if (noches > 0) {
      totalActual = noches * tarifaActual;
      const sufijo = habitacionPreferida ? ` · Hab. ${habitacionPreferida.numero || habitacionPreferida.id}` : '';
      document.getElementById('rDetalle').textContent = `${noches} noche${noches > 1 ? 's' : ''} · ${habitacionActual}${sufijo}`;
      refrescarTotal();
      if (document.getElementById('qrBox').style.display === 'block') generarQrYape();
    } else {
      totalActual = 0;
      document.getElementById('rDetalle').textContent = 'La salida debe ser posterior';
      refrescarTotal();
    }
  }
}

function generarQrYape() {
  const m = document.getElementById('rMetodo')?.value || 'yape';
  const img = document.getElementById('qrPagoImg');
  if (img) {
    img.src = m === 'plin' ? 'assets/img/qr-plin.jpg' : 'assets/img/qr-yape.jpg';
    img.alt = m === 'plin' ? 'Código QR Plin 920 755 995' : 'Código QR Yape 920 755 995';
  }
  const montoEl = document.getElementById('qrMonto');
  if (montoEl) montoEl.textContent = 'S/ ' + Number(totalActual).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function copiarNumeroBilletera() {
  const num = '920755995';
  if (navigator.clipboard) {
    navigator.clipboard.writeText(num)
      .then(() => showToast('Número 920 755 995 copiado.', 'ok', 2200))
      .catch(() => showToast('Número Yape/Plin: 920 755 995', 'info'));
  } else {
    showToast('Número Yape/Plin: 920 755 995', 'info');
  }
}

function comprimirImagenComprobante(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = ev => {
      const img = new Image();
      img.onerror = () => reject(new Error('Archivo de imagen no válido.'));
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function actualizarMetodoPago() {
  const m = document.getElementById('rMetodo').value;
  const box = document.getElementById('qrBox');
  const badge = document.getElementById('pagoBadge');
  const app = document.getElementById('pagoApp');
  if (m === 'yape' || m === 'plin') {
    box.style.display = 'block';
    badge.textContent = m.toUpperCase();
    badge.className = 'pago-badge ' + m;
    app.textContent = m === 'yape' ? 'Yape' : 'Plin';
    generarQrYape();
  } else {
    box.style.display = 'none';
  }
}

export async function mostrarNombreArchivo(input) {
  const file = input.files && input.files[0];
  const nombreEl = document.getElementById('voucherNombre');
  const prevEl = document.getElementById('voucherPreview');
  if (!file) {
    voucherImagenDataUrl = null;
    if (nombreEl) nombreEl.textContent = 'No seleccionado';
    if (prevEl) { prevEl.style.display = 'none'; prevEl.src = ''; }
    return;
  }
  if (nombreEl) nombreEl.textContent = file.name + ' (procesando...)';
  try {
    voucherImagenDataUrl = await comprimirImagenComprobante(file);
    if (nombreEl) nombreEl.textContent = '✓ ' + file.name;
    if (prevEl) {
      prevEl.src = voucherImagenDataUrl;
      prevEl.style.display = 'block';
    }
    setError('errVoucher', '', true);
  } catch (err) {
    voucherImagenDataUrl = null;
    if (nombreEl) nombreEl.textContent = 'Error leyendo imagen';
    showToast(err.message || 'Imagen no válida.', 'err');
  }
}

export async function confirmarReserva() {
  if (reservaEnProceso) return;

  const nombre = document.getElementById('rNombre').value.trim();
  const dni = document.getElementById('rDni').value.trim();
  const correo = document.getElementById('rCorreo').value.trim();
  const tel = document.getElementById('rTelefono').value.trim();
  const metodo = document.getElementById('rMetodo').value;
  const huespedes = parseInt(document.getElementById('rHuespedes').value, 10) || 1;
  const voucherFile = document.getElementById('rVoucher').files[0];
  const voucherUrl = voucherFile ? voucherFile.name : null;
  const en = document.getElementById('rEntrada').value;
  const sa = document.getElementById('rSalida').value;

  const opVal = document.getElementById('rOperacion')?.value.trim() || '';
  const checks = [
    valFechas(),
    valDni(dni),
    valNombre(nombre),
    valCorreo(correo),
    valTelefono(tel),
    valOperacion(opVal),
    valVoucher()
  ];
  const fallos = checks.filter(ok => !ok).length;
  if (fallos > 0) {
    setFormSummary(`Revise ${fallos === 1 ? 'el campo marcado en rojo' : `los ${fallos} campos marcados en rojo`} antes de confirmar su reserva.`);
    showToast('Complete los campos marcados en rojo para continuar.', 'warn', 3200);
    document.querySelector('#cajaFormulario .input-err, #cajaFormulario .campo-error:not(:empty)')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  setFormSummary('');

  const btn = document.getElementById('btnConfirmarReserva');
  reservaEnProceso = true;
  if (btn) { btn.disabled = true; btn.textContent = 'Procesando...'; }

  const tipoSel = getTipoDocSeleccionado();
  const esVerificado = (tipoSel === 'DNI' || tipoSel === 'RUC') && docVerificadoState.verificado && docVerificadoState.numero === dni.replace(/\D/g, '');
  const tipoDoc = esVerificado ? docVerificadoState.tipoDocumento : tipoSel;

  let codigo, total, noches, qrToken, numeroHabitacion = '', voucher = '', pagoEstado = '', desdeServidor = false, esDuplicada = false;
  let respuesta = null;
  try {
    respuesta = await fetchWithTimeout(API_RESERVAS + '/api/reservas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tipoHabitacion: habitacionActual.replace('Habitación ', ''),
        nombre,
        dni,
        tipoDocumento: tipoDoc,
        documentoVerificado: esVerificado,
        correo,
        telefono: tel,
        fechaEntrada: en,
        fechaSalida: sa,
        metodoPago: metodo,
        huespedes,
        idempotencyKey,
        numeroHabitacionPreferida: habitacionPreferida ? String(habitacionPreferida.id) : null
      })
    }, 90000);
  } catch (e) {
    respuesta = null;
  }

  if (respuesta && respuesta.status === 400) {
    const data = await respuesta.json().catch(() => null);
    const mensaje = data && data.errores ? data.errores.join(' ') : (data?.error || 'Revise los datos ingresados.');
    showToast(mensaje, 'err', 5000);
    reservaEnProceso = false;
    if (btn) { btn.disabled = false; btn.textContent = tSafe('reserva_confirmar'); }
    return;
  }

  if (respuesta && respuesta.status === 409) {
    const data = await respuesta.json();
    const ex = data.reservaExistente;
    codigo = ex.codigo; total = ex.total; noches = ex.noches;
    qrToken = ex.qrToken || codigo; numeroHabitacion = ex.numeroHabitacion || '';
    desdeServidor = true; esDuplicada = true;
  } else if (respuesta && respuesta.ok) {
    const data = await respuesta.json();
    codigo = data.codigo; total = data.total; noches = data.noches;
    qrToken = data.qrToken || codigo; numeroHabitacion = data.numeroHabitacion || '';
    desdeServidor = true;

    try {
      const numeroOperacion = document.getElementById('rOperacion')?.value.trim() || null;
      const pr = await fetchWithTimeout(API_PAGOS + '/api/pagos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigoReserva: codigo,
          metodo,
          voucherUrl,
          numeroOperacion,
          voucherImagen: voucherImagenDataUrl,
          nombre,
          correo,
          monto: total
        })
      }, 25000);
      if (pr.ok) { const pd = await pr.json(); voucher = pd.voucher; pagoEstado = pd.estado; }
    } catch (e) { pagoEstado = 'pendiente'; }
  } else {
    const d1 = parseFechaLocal(en);
    const d2 = parseFechaLocal(sa);
    noches = Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)));
    total = noches * tarifaActual;
    codigo = 'TMP-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    qrToken = 'TMPQR-LOCAL-' + codigo;
    numeroHabitacion = habitacionPreferida ? String(habitacionPreferida.id) : '';
    const locales = JSON.parse(localStorage.getItem('tampur_reservas') || '[]');
    locales.push({
      codigo, qrToken, habitacion: habitacionActual, numeroHabitacion, llegada: en, salida: sa,
      noches, total, nombre, dni, correo, tel, estado: 'Pendiente', estadoEstadia: 'PENDIENTE',
      creado: new Date().toLocaleString('es-PE')
    });
    localStorage.setItem('tampur_reservas', JSON.stringify(locales));
  }

  ultimoPaseConfirmado = {
    codigo,
    qrToken,
    qrPayload: construirQrPayload(codigo, qrToken),
    nombre,
    tipoHabitacion: habitacionActual.replace('Habitación ', ''),
    numeroHabitacion,
    fechaEntrada: en,
    fechaSalida: sa,
    total
  };

  document.getElementById('cajaFormulario').style.display = 'none';
  document.getElementById('cajaExito').style.display = 'block';
  document.getElementById('exitoTitulo').textContent = esDuplicada ? 'Ya tenías esta reserva' : '¡Reserva Registrada!';
  document.getElementById('exitoSub').textContent = esDuplicada
    ? 'Encontramos una reserva activa con los mismos datos. Aquí tienes tu Pase QR.'
    : (desdeServidor
      ? 'Guarda o descarga tu Pase Digital QR para presentarlo en recepción al hacer Check-in y Check-out.'
      : 'Tu reserva fue guardada en modo local (sin conexión al servidor).');
  document.getElementById('exitoCodigo').textContent = codigo;
  const habEl = document.getElementById('exitoHab');
  if (habEl) habEl.textContent = numeroHabitacion ? `${habitacionActual} · Habitación ${numeroHabitacion}` : habitacionActual;
  renderQrSvg(document.getElementById('exitoQrWrap'), ultimoPaseConfirmado.qrPayload, 5);

  const vNode = document.getElementById('exitoVoucher');
  if (voucher) {
    vNode.style.display = 'block';
    vNode.innerHTML = `Voucher: <b style="color:var(--text-main);">${escapeHtml(voucher)}</b> · Pago: <span style="color:#10b981;">${escapeHtml(pagoEstado)}</span>`;
  } else {
    vNode.style.display = 'none';
  }
  showToast('Reserva registrada con Pase QR.', 'ok');
}

export function descargarPaseActualPng() { if (ultimoPaseConfirmado) descargarPaseQrPng(ultimoPaseConfirmado); }
export function copiarEnlacePaseActual() { if (ultimoPaseConfirmado) copiarEnlacePase(ultimoPaseConfirmado); }

// ── Modal Pase Digital QR (Consulta pública / Visor Admin) ──
export function abrirConsultaPase() {
  const m = document.getElementById('modalPaseQr');
  if (!m) return;
  document.getElementById('paseConsultaForm').style.display = 'block';
  document.getElementById('paseResultadoView').style.display = 'none';
  document.getElementById('pError').classList.remove('visible');
  m.classList.add('abierto');
}

export function cerrarModalPase() {
  document.getElementById('modalPaseQr')?.classList.remove('abierto');
}

export function mostrarPaseEnVisor(pase, modoAdmin = false) {
  const m = document.getElementById('modalPaseQr');
  if (!m || !pase) return;
  paseVisorActual = pase;
  document.getElementById('paseConsultaForm').style.display = 'none';
  document.getElementById('paseResultadoView').style.display = 'block';
  document.getElementById('pvNombre').textContent = pase.nombre || 'Huésped';
  document.getElementById('pvSub').textContent = `${pase.tipoHabitacion || ''}${pase.numeroHabitacion ? ' · Hab. ' + pase.numeroHabitacion : ''} · ${pase.huespedes || 1} huésped(es)`;
  document.getElementById('pvCodigo').textContent = pase.codigo || '---';
  document.getElementById('pvEstadoEstadia').innerHTML = badgeEstadoEstadia(pase.estadoEstadia, pase.estado);
  renderQrSvg(document.getElementById('pvQrWrap'), pase.qrPayload || construirQrPayload(pase.codigo, pase.qrToken), 5);

  const det = document.getElementById('pvDetalles');
  if (det) {
    det.innerHTML = `
      <div><span>Llegada</span><b>${escapeHtml(pase.fechaEntrada)}</b></div>
      <div><span>Salida</span><b>${escapeHtml(pase.fechaSalida)}</b></div>
      <div><span>Estado</span><b>${escapeHtml(pase.estado)}</b></div>
      <div><span>Total</span><b>S/ ${Number(pase.total || 0).toLocaleString('en-US')}</b></div>
      ${pase.checkinRealEn ? `<div><span>Check-in real</span><b>${escapeHtml(formatearFechaHora(pase.checkinRealEn))}</b></div>` : ''}
      ${pase.checkoutRealEn ? `<div><span>Check-out real</span><b>${escapeHtml(formatearFechaHora(pase.checkoutRealEn))}</b></div>` : ''}
    `;
  }
  const btnWa = document.getElementById('btnPaseWhatsapp');
  if (btnWa) btnWa.style.display = modoAdmin ? 'block' : 'none';
  m.classList.add('abierto');
}

export async function consultarMiPaseQr() {
  const codigo = (document.getElementById('pCodigo')?.value || '').trim().toUpperCase();
  const dni = (document.getElementById('pDni')?.value || '').trim();
  const errEl = document.getElementById('pError');
  const btn = document.getElementById('btnConsultarPase');
  errEl.classList.remove('visible');
  setError('errPCodigo', '');
  setError('errPDni', '');

  let okPase = true;
  if (!codigo) { setError('errPCodigo', 'Ingrese su código de reserva (ej. TMP-A1B2C3).'); okPase = false; }
  else if (codigo.length < 6) { setError('errPCodigo', 'El código debe tener al menos 6 caracteres.'); okPase = false; }
  else setError('errPCodigo', '', true);

  if (!dni) { setError('errPDni', 'Ingrese su DNI, RUC, Pasaporte o CE registrado.'); okPase = false; }
  else if (dni.length < 6) { setError('errPDni', 'El documento debe tener al menos 6 caracteres.'); okPase = false; }
  else setError('errPDni', '', true);

  if (!okPase) return;

  btn.disabled = true;
  btn.textContent = 'Buscando...';
  try {
    const res = await fetchWithTimeout(API_RESERVAS + '/api/checkin-out/consultar-pase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo, dni })
    }, 15000);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      errEl.textContent = data.error || 'No encontramos una reserva con esos datos.';
      errEl.classList.add('visible');
    } else {
      mostrarPaseEnVisor(data, false);
    }
  } catch (e) {
    errEl.textContent = 'No se pudo conectar con el servidor.';
    errEl.classList.add('visible');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ver mi Pase QR';
  }
}

export async function verificarParametroPaseUrl() {
  const token = new URLSearchParams(window.location.search).get('pase');
  if (!token) return;
  try {
    const res = await fetchWithTimeout(API_RESERVAS + '/api/checkin-out/pase/' + encodeURIComponent(token), {}, 12000);
    if (res.ok) mostrarPaseEnVisor(await res.json(), false);
  } catch (e) {}
}

export function descargarPaseVisorPng() { if (paseVisorActual) descargarPaseQrPng(paseVisorActual); }
export function copiarEnlacePaseVisor() { if (paseVisorActual) copiarEnlacePase(paseVisorActual); }
export function enviarPaseWhatsapp() { if (paseVisorActual) compartirPaseWhatsapp(paseVisorActual); }

export function initBookingModalListeners() {
  const modal = document.getElementById('modalReserva');
  if (modal) modal.addEventListener('click', e => { if (e.target === modal) cerrarModal(); });
  ['rEntrada', 'rSalida'].forEach(id => document.getElementById(id)?.addEventListener('change', () => {
    calcular();
    if (document.getElementById('rEntrada')?.value && document.getElementById('rSalida')?.value) valFechas();
  }));
  document.getElementById('rMetodo')?.addEventListener('change', actualizarMetodoPago);
  document.getElementById('rTipoDoc')?.addEventListener('change', actualizarTipoDocumento);

  let timer = null;
  ['rNombre', 'rDni', 'rCorreo', 'rTelefono', 'rOperacion', 'rEntrada', 'rSalida'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('blur', () => {
      if (id === 'rNombre') valNombre(el.value);
      else if (id === 'rDni') {
        valDni(el.value);
        const tipo = getTipoDocSeleccionado();
        const digits = el.value.replace(/\D/g, '');
        if (((tipo === 'DNI' && digits.length === 8) || (tipo === 'RUC' && digits.length === 11)) && !docVerificadoState.verificado) {
          consultarDecolectaReserva(true);
        }
      }
      else if (id === 'rCorreo') valCorreo(el.value);
      else if (id === 'rTelefono') valTelefono(el.value);
      else if (id === 'rOperacion') valOperacion(el.value);
      else if (id === 'rEntrada' || id === 'rSalida') valFechas();
    });
    el.addEventListener('input', () => {
      setFormSummary('');
      if (id === 'rDni') {
        const tipo = getTipoDocSeleccionado();
        const limpio = el.value.trim();
        if (docVerificadoState.verificado && docVerificadoState.numero !== limpio) {
          docVerificadoState = { verificado: false, tipoDocumento: tipo, numero: '', nombre: '' };
          setDocStatus('', '');
        }
        clearTimeout(timer);
        if ((tipo === 'DNI' && /^\d{8}$/.test(limpio)) || (tipo === 'RUC' && /^(10|15|17|20)\d{9}$/.test(limpio))) {
          timer = setTimeout(() => consultarDecolectaReserva(true), 450);
        }
        if (el.classList.contains('input-err')) valDni(el.value);
      } else if (id === 'rNombre' && el.classList.contains('input-err')) valNombre(el.value);
      else if (id === 'rCorreo' && el.classList.contains('input-err')) valCorreo(el.value);
      else if (id === 'rTelefono' && el.classList.contains('input-err')) valTelefono(el.value);
      else if (id === 'rOperacion' && el.classList.contains('input-err')) valOperacion(el.value);
    });
  });
}
