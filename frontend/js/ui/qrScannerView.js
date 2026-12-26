// SRP: Módulo del Escáner QR de Recepción (Check-in / Check-out, Cámara + USB + Conteo en Producción).

import { API_RESERVAS, fetchAdmin } from '../core/apiClient.js';
import { escapeHtml, formatearFechaHora, badgeEstadoEstadia, reproducirBeep, showToast, svgIcon } from '../core/utils.js';
import { exportarReporteExcelProfesional } from '../services/excelReportService.js';

let qrScannerInst = null;
let qrCamaraActiva = false;
let qrCamaraIniciando = false;
let qrEscaneoEnCurso = false;
let qrPopupAbierto = false;
let qrUltimoTexto = '';
let qrUltimoTs = 0;
let qrFallosLectura = 0;
let qrHistorialCache = [];
const MAX_INTENTOS_CAMARA = 3; // 1 intento inicial + 2 reintentos

function cerrarPopupQr() {
  qrPopupAbierto = false;
  document.getElementById('qrResultPopup')?.remove();
}

function mostrarPopupQr({ tipo = 'ok', badge = '', titulo = '', mensaje = '', monto = null, reserva = null, textoPrimario = '', onPrimario = null, textoCerrar = 'Cerrar' }) {
  cerrarPopupQr();
  qrPopupAbierto = true;
  const overlay = document.createElement('div');
  overlay.id = 'qrResultPopup';
  overlay.className = 'qr-result-overlay';

  const icoName = tipo === 'ok' ? 'checkCircle' : (tipo === 'warn' ? 'alert' : 'ban');
  const montoHtml = monto !== null
    ? `<div class="va-amount-banner" style="margin:12px 0;text-align:center;">
         <span>Cobrar en efectivo en recepción</span>
         <b>S/ ${Number(monto).toFixed(2)}</b>
       </div>`
    : '';
  const resHtml = reserva
    ? `<div class="qr-pop-meta">
         <div><span>Huésped</span><b>${escapeHtml(reserva.nombre || '—')}</b></div>
         <div><span>Reserva</span><b>${escapeHtml(reserva.codigo || '—')}</b></div>
         <div><span>Habitación</span><b>${escapeHtml(reserva.numeroHabitacion ? '#' + reserva.numeroHabitacion : 'Por asignar')} · ${escapeHtml(reserva.tipoHabitacion || '')}</b></div>
         <div><span>Documento</span><b>${escapeHtml((reserva.tipoDocumento || 'DNI') + ': ' + (reserva.dni || '—'))}</b></div>
       </div>`
    : '';

  overlay.innerHTML = `
    <div class="qr-result-sheet qr-pop-${escapeHtml(tipo)}" role="dialog" aria-modal="true">
      <div class="qr-pop-icon ${escapeHtml(tipo)}">${svgIcon(icoName, 'ui-ico-lg')}</div>
      ${badge ? `<span class="qr-pop-badge ${escapeHtml(tipo)}">${escapeHtml(badge)}</span>` : ''}
      <h3>${escapeHtml(titulo)}</h3>
      ${mensaje ? `<p class="qr-pop-msg">${escapeHtml(mensaje)}</p>` : ''}
      ${montoHtml}
      ${resHtml}
      <div class="qr-pop-actions">
        ${textoPrimario ? `<button type="button" class="btn btn-primario btn-ico-inline" id="btnQrPopPrimario" style="width:100%;">${svgIcon('check')} ${escapeHtml(textoPrimario)}</button>` : ''}
        <button type="button" class="${textoPrimario ? 'btn-sm btn-eliminar' : 'btn btn-primario'}" id="btnQrPopCerrar" style="width:100%;padding:12px 16px;">${escapeHtml(textoCerrar)}</button>
      </div>
    </div>
  `;

  overlay.addEventListener('click', e => {
    if (e.target === overlay) cerrarPopupQr();
  });
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));

  document.getElementById('btnQrPopCerrar')?.addEventListener('click', cerrarPopupQr);
  if (textoPrimario && typeof onPrimario === 'function') {
    document.getElementById('btnQrPopPrimario')?.addEventListener('click', () => {
      cerrarPopupQr();
      onPrimario();
    });
  }
}

function actualizarBotonesCamara() {
  const btnStart = document.getElementById('btnQrCamStart');
  const btnStop = document.getElementById('btnQrCamStop');
  if (btnStart) {
    btnStart.classList.toggle('qr-cam-hidden', qrCamaraActiva);
    btnStart.disabled = qrCamaraIniciando;
  }
  if (btnStop) {
    btnStop.classList.toggle('qr-cam-hidden', !qrCamaraActiva);
  }
}

function pintarEstadoIdleCamara() {
  const readerEl = document.getElementById('qrReaderBox');
  if (!readerEl || qrCamaraActiva) return;
  readerEl.innerHTML = `<div class="qr-reader-idle">${svgIcon('camera')}<span>Cámara desactivada · Presione <b>Activar Cámara QR</b> para escanear</span></div>`;
}

function cambiarASoloManual(motivo) {
  const camWrap = document.getElementById('qrCameraSection');
  const statusEl = document.getElementById('qrScanFeedback');
  const manualBox = document.querySelector('.qr-manual-box');
  const inp = document.getElementById('qrManualInput');
  if (camWrap) camWrap.classList.add('qr-cam-hidden');
  if (manualBox) manualBox.classList.add('manual-focus-ring');
  if (statusEl) {
    statusEl.innerHTML = `
      <div class="qr-alert warn">
        <b>Modo solo ingreso manual activado:</b> ${escapeHtml(motivo)}
        <div style="margin-top:8px;">
          <button type="button" class="btn-sm btn-eliminar btn-ico-inline" id="btnReactivarCamara">${svgIcon('camera')} Volver a intentar con cámara</button>
        </div>
      </div>`;
    document.getElementById('btnReactivarCamara')?.addEventListener('click', () => {
      qrFallosLectura = 0;
      if (camWrap) camWrap.classList.remove('qr-cam-hidden');
      if (manualBox) manualBox.classList.remove('manual-focus-ring');
      pintarEstadoIdleCamara();
      actualizarBotonesCamara();
      iniciarCamaraQr();
    });
  }
  inp?.focus();
}

export async function detenerCamaraQr() {
  cerrarPopupQr();
  if (qrScannerInst && qrCamaraActiva) {
    try {
      await qrScannerInst.stop();
      qrScannerInst.clear();
    } catch (e) {}
  }
  qrCamaraActiva = false;
  qrCamaraIniciando = false;
  qrScannerInst = null;
  actualizarBotonesCamara();
  pintarEstadoIdleCamara();
}

export async function iniciarCamaraQr() {
  if (qrCamaraIniciando || qrCamaraActiva) return;
  const readerEl = document.getElementById('qrReaderBox');
  const statusEl = document.getElementById('qrScanFeedback');
  if (!readerEl) return;

  if (typeof window.Html5Qrcode === 'undefined') {
    cambiarASoloManual('No se pudo cargar el módulo de cámara. Escriba el código TMP-XXXXXX manualmente o use un lector USB.');
    return;
  }

  qrCamaraIniciando = true;
  qrFallosLectura = 0;
  actualizarBotonesCamara();

  const esperar = ms => new Promise(r => setTimeout(r, ms));
  let camarasDisponibles = [];
  try {
    camarasDisponibles = await window.Html5Qrcode.getCameras();
  } catch (e) {
    camarasDisponibles = [];
  }

  const configuraciones = [
    { facingMode: 'environment' },
    camarasDisponibles[0]?.id || { facingMode: 'user' },
    camarasDisponibles[1]?.id || { facingMode: 'environment' }
  ];

  let ultimoError = '';
  for (let intento = 1; intento <= MAX_INTENTOS_CAMARA; intento++) {
    try {
      if (statusEl) {
        statusEl.innerHTML = `<div class="qr-alert info">${intento === 1
          ? 'Iniciando cámara QR...'
          : `No se reconoció la cámara. Reintentando automáticamente (intento ${intento} de ${MAX_INTENTOS_CAMARA})...`}</div>`;
      }
      readerEl.innerHTML = '';
      qrScannerInst = new window.Html5Qrcode('qrReaderBox');
      await qrScannerInst.start(
        configuraciones[intento - 1],
        { fps: 10, qrbox: { width: 240, height: 240 } },
        decodedText => {
          const ahora = Date.now();
          if (qrEscaneoEnCurso || qrPopupAbierto) return;
          if (decodedText === qrUltimoTexto && ahora - qrUltimoTs < 5000) return;
          qrUltimoTexto = decodedText;
          qrUltimoTs = ahora;
          procesarLecturaQr(decodedText, 'QR_CAMARA');
        },
        () => {}
      );
      qrCamaraActiva = true;
      qrCamaraIniciando = false;
      actualizarBotonesCamara();
      if (statusEl) statusEl.innerHTML = '<div class="qr-alert ok">Cámara activa. Apunte al código QR del huésped.</div>';
      return;
    } catch (err) {
      ultimoError = err?.message || 'cámara no disponible o permiso denegado';
      try { await qrScannerInst?.clear(); } catch (e) {}
      qrScannerInst = null;
      if (intento < MAX_INTENTOS_CAMARA) {
        await esperar(850);
      }
    }
  }

  qrCamaraActiva = false;
  qrCamaraIniciando = false;
  actualizarBotonesCamara();
  cambiarASoloManual(`No se pudo activar la cámara tras ${MAX_INTENTOS_CAMARA} intentos (${ultimoError}). Ingrese el código manualmente o use lector USB.`);
}

export async function renderQrScanner() {
  document.getElementById('dashTitulo').textContent = 'Control QR · Check-in y Check-out';
  const cont = document.getElementById('dashContenido');
  cont.innerHTML = `
    <div id="qrKpisWrap" class="tarjetas-kpi">
      <div class="kpi"><div class="num">...</div><div class="lbl">Cargando conteos reales</div></div>
    </div>

    <div class="qr-workspace">
      <div class="qr-panel-card">
        <div class="qr-panel-head">
          <div>
            <h3>Escáner QR de Recepción</h3>
            <p class="qr-sub">Escanee el QR único del huésped con cámara, pistola USB o escriba el código.</p>
          </div>
          <label class="qr-modo-toggle">
            <input type="checkbox" id="qrModoDirecto" checked>
            <span>Registro directo 1-toque</span>
          </label>
        </div>

        <div id="qrCameraSection">
          <div id="qrReaderBox" class="qr-reader-box">
            <div class="qr-reader-idle">${svgIcon('camera')}<span>Cámara desactivada · Presione <b>Activar Cámara QR</b> para escanear</span></div>
          </div>

          <div class="qr-cam-actions">
            <button type="button" class="btn btn-primario btn-ico-inline" id="btnQrCamStart">${svgIcon('camera')} Activar Cámara QR</button>
            <button type="button" class="btn-sm btn-cancelar btn-ico-inline qr-cam-hidden" id="btnQrCamStop" style="padding:12px 20px;">${svgIcon('stop')} Detener Cámara</button>
          </div>
        </div>

        <div id="qrScanFeedback" style="margin-bottom:14px;"></div>

        <div class="qr-manual-box">
          <label for="qrManualInput">Lector USB o ingreso manual (Código TMP-XXXXXX o Token QR)</label>
          <div class="qr-manual-row">
            <input type="text" id="qrManualInput" placeholder="Escanee aquí o escriba TMP-XXXXXX..." autocomplete="off">
            <select id="qrAccionSelect">
              <option value="AUTO">Automático (Check-in / Check-out)</option>
              <option value="CHECK_IN">Solo Check-in</option>
              <option value="CHECK_OUT">Solo Check-out</option>
            </select>
            <button type="button" class="btn btn-primario" id="btnQrManualProc" style="padding:10px 20px;">Procesar</button>
          </div>
          <input type="text" id="qrObservacionInput" placeholder="Observación opcional (ej. entrega de llave, late check-out...)" class="qr-obs-input">
        </div>
      </div>

      <div class="qr-panel-card">
        <div class="qr-panel-head">
          <div>
            <h3>Huéspedes Alojados Ahora</h3>
            <p class="qr-sub">Clientes actualmente dentro del hotel tras escanear Check-in.</p>
          </div>
          <button type="button" class="btn-sm btn-confirmar btn-ico-inline" id="btnQrRefresh">${svgIcon('refresh')} Actualizar</button>
        </div>
        <div id="qrEnCasaList" class="qr-encasa-list"></div>
      </div>
    </div>

    <div class="qr-panel-card" style="margin-top:20px;">
      <div class="qr-panel-head">
        <div>
          <h3>Bitácora QR · Última Operación Aceptada</h3>
          <p class="qr-sub">Muestra el último Check-in o Check-out aceptado por cada reserva.</p>
        </div>
        <div class="panel-export-actions">
          <button type="button" class="btn-sm btn-confirmar btn-ico-inline" id="btnQrExportExcel">${svgIcon('excel')} Excel (.xlsx)</button>
          <button type="button" class="btn-sm btn-eliminar btn-ico-inline" id="btnQrExportCsv">${svgIcon('download')} CSV</button>
        </div>
      </div>
      <div id="qrHistorialWrap"></div>
    </div>
  `;

  document.getElementById('btnQrCamStart')?.addEventListener('click', iniciarCamaraQr);
  document.getElementById('btnQrCamStop')?.addEventListener('click', detenerCamaraQr);
  document.getElementById('btnQrManualProc')?.addEventListener('click', procesarInputManualQr);
  document.getElementById('btnQrRefresh')?.addEventListener('click', cargarDatosQrDashboard);
  document.getElementById('btnQrExportExcel')?.addEventListener('click', e => exportarReporteExcelProfesional(e.currentTarget));
  document.getElementById('btnQrExportCsv')?.addEventListener('click', exportarHistorialQrCsv);
  qrFallosLectura = 0;
  actualizarBotonesCamara();

  const inpManual = document.getElementById('qrManualInput');
  if (inpManual) {
    inpManual.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        procesarInputManualQr();
      }
    });
  }

  await cargarDatosQrDashboard();
}

export async function cargarDatosQrDashboard() {
  try {
    const [resResumen, resHist] = await Promise.all([
      fetchAdmin(API_RESERVAS + '/api/checkin-out/resumen'),
      fetchAdmin(API_RESERVAS + '/api/checkin-out/historial')
    ]);
    if (!resResumen.ok) throw new Error('resumen');
    const resumen = await resResumen.json();
    const historial = resHist.ok ? await resHist.json() : [];
    qrHistorialCache = historial;
    pintarResumenQr(resumen);
    pintarHistorialQr(historial);
  } catch (e) {
    if (e.message === '401') return;
    const kpis = document.getElementById('qrKpisWrap');
    if (kpis) kpis.innerHTML = '<div class="qr-alert err">No se pudo cargar el resumen QR desde el servidor.</div>';
  }
}

function pintarResumenQr(r) {
  const kpis = document.getElementById('qrKpisWrap');
  if (kpis) {
    kpis.innerHTML = `
      <div class="kpi kpi-qr-in"><div class="num">${Number(r.checkinsHoy || 0)} <small>/ ${Number(r.esperadosLlegadaHoy || 0)}</small></div><div class="lbl">Check-ins Hoy (QR)</div></div>
      <div class="kpi kpi-qr-out"><div class="num">${Number(r.checkoutsHoy || 0)} <small>/ ${Number(r.esperadosSalidaHoy || 0)}</small></div><div class="lbl">Check-outs Hoy (QR)</div></div>
      <div class="kpi kpi-qr-house"><div class="num">${Number(r.alojadosActualesReservas || 0)} <small>(${Number(r.alojadosActualesPersonas || 0)} pers.)</small></div><div class="lbl">Alojados en Hotel Ahora</div></div>
      <div class="kpi"><div class="num">${Number(r.pendientesLlegadaHoy || 0)}</div><div class="lbl">Por Llegar Hoy</div></div>
      <div class="kpi"><div class="num">${Number(r.pendientesSalidaHoy || 0)}</div><div class="lbl">Por Salir Hoy</div></div>
      <div class="kpi"><div class="num">${Number(r.totalHistoricoCheckins || 0)} / ${Number(r.totalHistoricoCheckouts || 0)}</div><div class="lbl">Histórico In / Out</div></div>
    `;
  }

  const enCasaEl = document.getElementById('qrEnCasaList');
  if (enCasaEl) {
    const lista = r.enCasaLista || [];
    if (!lista.length) {
      enCasaEl.innerHTML = '<p style="color:var(--text-muted);font-size:.9rem;padding:18px 0;">No hay huéspedes alojados con Check-in activo en este momento.</p>';
    } else {
      enCasaEl.innerHTML = lista.map(item => `
        <div class="qr-encasa-item">
          <div>
            <b>${escapeHtml(item.nombre)}</b>
            <span class="qr-hab-chip">Hab. ${escapeHtml(item.numeroHabitacion || 'S/N')} · ${escapeHtml(item.tipoHabitacion)}</span>
            <div class="qr-encasa-meta">
              ${escapeHtml(item.codigo)} · Doc: ${escapeHtml(item.dni)} · ${Number(item.huespedes || 1)} huésp. · Salida: ${escapeHtml(item.fechaSalida)}
            </div>
            <div class="qr-encasa-meta">Ingreso QR: ${escapeHtml(formatearFechaHora(item.checkinRealEn))}</div>
          </div>
          <button type="button" class="btn-sm btn-cancelar" data-checkout-token="${escapeHtml(item.qrToken || item.codigo)}">Registrar Check-out</button>
        </div>
      `).join('');

      enCasaEl.querySelectorAll('[data-checkout-token]').forEach(btn => {
        btn.addEventListener('click', () => {
          ejecutarEscaneoQrBackend(btn.dataset.checkoutToken, 'CHECK_OUT', 'MANUAL', true);
        });
      });
    }
  }
}

function pintarHistorialQr(eventos) {
  const wrap = document.getElementById('qrHistorialWrap');
  if (!wrap) return;
  if (!eventos || !eventos.length) {
    wrap.innerHTML = '<p style="color:var(--text-muted);font-size:.9rem;padding:14px 0;">Aún no hay escaneos QR registrados.</p>';
    return;
  }
  const filas = eventos.map(ev => `
    <tr>
      <td data-label="Fecha / Hora">${escapeHtml(formatearFechaHora(ev.creadoEn))}</td>
      <td data-label="Evento"><span class="badge-estadia ${ev.tipoEvento === 'CHECK_IN' ? 'in' : 'out'}">${ev.tipoEvento === 'CHECK_IN' ? 'CHECK-IN' : 'CHECK-OUT'}</span></td>
      <td data-label="Reserva"><b>${escapeHtml(ev.codigoReserva)}</b></td>
      <td data-label="Huésped">${escapeHtml(ev.huespedNombre)}<br><small style="color:var(--text-muted)">Doc: ${escapeHtml(ev.huespedDni)}</small></td>
      <td data-label="Habitación">${escapeHtml(ev.numeroHabitacion || '—')} <small>(${escapeHtml(ev.tipoHabitacion || '')})</small></td>
      <td data-label="Pers.">${Number(ev.huespedes || 1)}</td>
      <td data-label="Operador">${escapeHtml(ev.operador || 'admin')}</td>
      <td data-label="Método"><span class="chip-metodo">${escapeHtml(ev.metodoEscaneo || 'QR')}</span></td>
    </tr>
  `).join('');

  wrap.innerHTML = `
    <div class="tabla-wrap">
      <table class="tabla tabla-responsive-cards">
        <thead>
          <tr><th>Fecha / Hora (Perú)</th><th>Evento</th><th>Reserva</th><th>Huésped</th><th>Habitación</th><th>Pers.</th><th>Operador</th><th>Método</th></tr>
        </thead>
        <tbody>${filas}</tbody>
      </table>
    </div>
  `;
}

function procesarInputManualQr() {
  const inp = document.getElementById('qrManualInput');
  const val = (inp?.value || '').trim();
  if (!val) {
    const fb = document.getElementById('qrScanFeedback');
    if (fb) fb.innerHTML = '<div class="qr-alert warn">Ingrese un código de reserva (ej. TMP-A1B2C3) o escanee el código QR del huésped.</div>';
    inp?.focus();
    return;
  }
  procesarLecturaQr(val, 'MANUAL');
  inp.value = '';
  inp.focus();
}

async function procesarLecturaQr(codigoQr, metodoEscaneo) {
  const directo = document.getElementById('qrModoDirecto')?.checked;
  const accion = document.getElementById('qrAccionSelect')?.value || 'AUTO';
  if (directo) {
    await ejecutarEscaneoQrBackend(codigoQr, accion, metodoEscaneo, false);
  } else {
    await prevalidarQrBackend(codigoQr, metodoEscaneo);
  }
}

async function prevalidarQrBackend(codigoQr, metodoEscaneo) {
  const fb = document.getElementById('qrScanFeedback');
  if (fb) fb.innerHTML = '<div class="qr-alert info">Verificando Pase QR...</div>';
  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/checkin-out/validar', {
      method: 'POST',
      body: JSON.stringify({ codigoQr })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      reproducirBeep(false);
      if (metodoEscaneo === 'QR_CAMARA' && res.status === 404) {
        qrFallosLectura++;
        if (qrFallosLectura >= MAX_INTENTOS_CAMARA) {
          await detenerCamaraQr();
          cambiarASoloManual(`No se reconoció el código QR tras ${MAX_INTENTOS_CAMARA} intentos. Escriba el código TMP-XXXXXX del huésped manualmente.`);
        } else {
          const restantes = MAX_INTENTOS_CAMARA - qrFallosLectura;
          fb.innerHTML = `<div class="qr-alert warn">QR no reconocido (intento ${qrFallosLectura} de ${MAX_INTENTOS_CAMARA}). Intente enfocar nuevamente — ${restantes === 1 ? 'queda 1 intento' : `quedan ${restantes} intentos`} antes de pasar a ingreso manual.</div>`;
        }
        return;
      }
      fb.innerHTML = `<div class="qr-alert err">${escapeHtml(data.error || 'QR inválido.')}</div>`;
      return;
    }
    qrFallosLectura = 0;
    const r = data.reserva;
    reproducirBeep(data.valida);
    const accionTxt = data.siguienteAccion === 'CHECK_IN' ? 'CHECK-IN' : 'CHECK-OUT';
    mostrarPopupQr({
      tipo: data.bloqueado ? 'err' : (data.aviso ? 'warn' : 'ok'),
      badge: data.bloqueado ? 'Acceso bloqueado' : `Listo para ${accionTxt}`,
      titulo: data.bloqueado ? 'Pase QR bloqueado' : 'QR reconocido correctamente',
      mensaje: data.motivoBloqueo || data.aviso || `Confirme el ${accionTxt} para registrar el movimiento.`,
      monto: (r.metodoPago === 'efectivo' && r.estado === 'Pendiente' && !data.bloqueado) ? Number(r.total || 0) : null,
      reserva: r,
      textoPrimario: !data.bloqueado ? `Confirmar ${accionTxt}` : '',
      onPrimario: !data.bloqueado ? () => ejecutarEscaneoQrBackend(codigoQr, data.siguienteAccion, metodoEscaneo, true) : null,
      textoCerrar: data.bloqueado ? 'Entendido' : 'Cancelar'
    });
    fb.innerHTML = `
      <div class="qr-preview-card ${data.bloqueado ? 'blocked' : ''}">
        <div class="qr-preview-top">
          <b>${escapeHtml(r.nombre)}</b>
          ${badgeEstadoEstadia(r.estadoEstadia, r.estado)}
        </div>
        <p>${escapeHtml(r.codigo)} · Doc: ${escapeHtml(r.dni)} ${r.documentoVerificado ? '<span class="badge-verif">✓ Verificado</span>' : ''} · Hab: <b>${escapeHtml(r.numeroHabitacion || 'Sin asignar')}</b> (${escapeHtml(r.tipoHabitacion)})</p>
        <p>Fechas: ${escapeHtml(r.fechaEntrada)} → ${escapeHtml(r.fechaSalida)} · Estado reserva: <b>${escapeHtml(r.estado)}</b></p>
        ${data.aviso ? `<div class="qr-alert warn">${escapeHtml(data.aviso)}</div>` : ''}
        ${data.motivoBloqueo ? `<div class="qr-alert err">${escapeHtml(data.motivoBloqueo)}</div>` : ''}
        ${!data.bloqueado ? `<div style="margin-top:12px;"><button type="button" class="btn btn-primario" id="btnConfirmPreviewScan">Confirmar ${accionTxt}</button></div>` : ''}
      </div>
    `;
    document.getElementById('btnConfirmPreviewScan')?.addEventListener('click', () => {
      ejecutarEscaneoQrBackend(codigoQr, data.siguienteAccion, metodoEscaneo, true);
    });
  } catch (e) {
    if (e.message !== '401' && fb) fb.innerHTML = '<div class="qr-alert err">Error de conexión validando el QR.</div>';
  }
}

export async function ejecutarEscaneoQrBackend(codigoQr, accion, metodoEscaneo, forzar) {
  if (qrEscaneoEnCurso) return;
  qrEscaneoEnCurso = true;
  const fb = document.getElementById('qrScanFeedback');
  const obsVal = document.getElementById('qrObservacionInput')?.value.trim() || '';
  if (fb) fb.innerHTML = '<div class="qr-alert info">Procesando escaneo QR...</div>';

  try {
    const res = await fetchAdmin(API_RESERVAS + '/api/checkin-out/escanear', {
      method: 'POST',
      body: JSON.stringify({
        codigoQr,
        accion: accion || 'AUTO',
        metodoEscaneo: metodoEscaneo || 'QR_CAMARA',
        forzar: Boolean(forzar),
        observacion: obsVal || null
      })
    });
    const data = await res.json().catch(() => ({}));

    if (res.status === 409 && data.requiereConfirmacion) {
      reproducirBeep(false);
      if (data.requiereCobroEfectivo) {
        const montoNum = Number(data.montoCobrar || data.reserva?.total || 0);
        const montoFmt = montoNum.toFixed(2);
        mostrarPopupQr({
          tipo: 'warn',
          badge: 'QR Escaneado · Cobro Pendiente',
          titulo: 'Cobro en Efectivo Requerido',
          mensaje: 'Cobre el monto exacto en recepción antes de entregar la llave y confirmar el Check-in.',
          monto: montoNum,
          reserva: data.reserva || null,
          textoPrimario: `Cobré S/ ${montoFmt} · Confirmar y Hacer Check-in`,
          onPrimario: () => ejecutarEscaneoQrBackend(codigoQr, 'CHECK_IN', metodoEscaneo, true),
          textoCerrar: 'Cancelar'
        });
        if (fb) {
          fb.innerHTML = `
            <div class="qr-alert warn">
              <b>Cobro en efectivo requerido:</b> ${escapeHtml(data.error)}
              <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primario btn-ico-inline" id="btnForceCobroCheckin">${svgIcon('check')} Cobré S/ ${montoFmt} · Confirmar y Hacer Check-in</button>
              </div>
            </div>`;
          document.getElementById('btnForceCobroCheckin')?.addEventListener('click', () => {
            ejecutarEscaneoQrBackend(codigoQr, 'CHECK_IN', metodoEscaneo, true);
          });
        }
      } else {
        mostrarPopupQr({
          tipo: 'warn',
          badge: 'Confirmar Check-out',
          titulo: 'Check-in muy reciente',
          mensaje: data.error || 'Confirme si realmente desea registrar el Check-out ahora.',
          reserva: data.reserva || null,
          textoPrimario: 'Sí, confirmar Check-out ahora',
          onPrimario: () => ejecutarEscaneoQrBackend(codigoQr, 'CHECK_OUT', metodoEscaneo, true),
          textoCerrar: 'Cancelar'
        });
        if (fb) {
          fb.innerHTML = `
            <div class="qr-alert warn">
              <b>Atención:</b> ${escapeHtml(data.error)}
              <div style="margin-top:10px;"><button type="button" class="btn-sm btn-cancelar" id="btnForceCheckoutQr">Sí, confirmar Check-out ahora</button></div>
            </div>`;
          document.getElementById('btnForceCheckoutQr')?.addEventListener('click', () => {
            ejecutarEscaneoQrBackend(codigoQr, 'CHECK_OUT', metodoEscaneo, true);
          });
        }
      }
      return;
    }

    if (!res.ok) {
      reproducirBeep(false);
      if (metodoEscaneo === 'QR_CAMARA' && res.status === 404) {
        qrFallosLectura++;
        if (qrFallosLectura >= MAX_INTENTOS_CAMARA) {
          await detenerCamaraQr();
          cambiarASoloManual(`No se reconoció el código QR tras ${MAX_INTENTOS_CAMARA} intentos. Escriba el código TMP-XXXXXX del huésped manualmente.`);
        } else if (fb) {
          const restantes = MAX_INTENTOS_CAMARA - qrFallosLectura;
          fb.innerHTML = `<div class="qr-alert warn">QR no reconocido (intento ${qrFallosLectura} de ${MAX_INTENTOS_CAMARA}). Enfoque nuevamente — ${restantes === 1 ? 'queda 1 intento' : `quedan ${restantes} intentos`} antes de habilitar solo ingreso manual.</div>`;
        }
        return;
      }
      mostrarPopupQr({
        tipo: 'err',
        badge: 'Operación detenida',
        titulo: 'No se pudo procesar el QR',
        mensaje: data.error || 'No se pudo registrar el escaneo.',
        reserva: data.reserva || null,
        textoCerrar: 'Entendido'
      });
      if (fb) fb.innerHTML = `<div class="qr-alert err">${escapeHtml(data.error || 'No se pudo registrar el escaneo.')}</div>`;
      return;
    }

    qrFallosLectura = 0;
    reproducirBeep(true);
    showToast(data.mensaje || 'Escaneo registrado.', 'ok');
    const obsInp = document.getElementById('qrObservacionInput');
    if (obsInp) obsInp.value = '';
    const esCheckIn = data.accionEjecutada === 'CHECK_IN';
    mostrarPopupQr({
      tipo: 'ok',
      badge: esCheckIn ? 'CHECK-IN REGISTRADO' : 'CHECK-OUT COMPLETADO',
      titulo: '¡QR Escaneado Correctamente!',
      mensaje: data.mensaje || (esCheckIn ? 'Ingreso registrado y habitación marcada como Ocupada.' : 'Salida registrada y habitación enviada a Limpieza.'),
      reserva: data.reserva || null,
      textoCerrar: 'Listo · Escanear siguiente'
    });
    if (fb) {
      fb.innerHTML = `<div class="qr-alert ok"><b>${esCheckIn ? '✓ CHECK-IN REGISTRADO' : '✔ CHECK-OUT COMPLETADO'}:</b> ${escapeHtml(data.mensaje)}</div>`;
    }
    if (data.resumen) pintarResumenQr(data.resumen);
    const resHist = await fetchAdmin(API_RESERVAS + '/api/checkin-out/historial');
    if (resHist.ok) {
      qrHistorialCache = await resHist.json();
      pintarHistorialQr(qrHistorialCache);
    }
  } catch (e) {
    if (e.message !== '401' && fb) fb.innerHTML = '<div class="qr-alert err">Error de red al procesar el escaneo QR.</div>';
  } finally {
    qrEscaneoEnCurso = false;
  }
}

function exportarHistorialQrCsv() {
  if (!qrHistorialCache.length) {
    showToast('No hay eventos QR para exportar.', 'warn');
    return;
  }
  const cab = ['FechaHoraLima', 'Evento', 'CodigoReserva', 'Huesped', 'Documento', 'TipoHabitacion', 'Habitacion', 'Huespedes', 'Operador', 'Metodo', 'Observacion'];
  const filas = qrHistorialCache.map(ev => [
    formatearFechaHora(ev.creadoEn),
    ev.tipoEvento || '',
    ev.codigoReserva || '',
    ev.huespedNombre || '',
    ev.huespedDni || '',
    ev.tipoHabitacion || '',
    ev.numeroHabitacion || '',
    ev.huespedes || 1,
    ev.operador || '',
    ev.metodoEscaneo || '',
    ev.observacion || ''
  ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));

  const csv = '\uFEFF' + [cab.join(','), ...filas].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `HotelTampur-CheckInOut-QR-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  showToast('Bitácora QR exportada en CSV.', 'ok');
}
