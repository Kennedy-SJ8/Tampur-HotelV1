// SRP: Módulo del Escáner QR de Recepción (Check-in / Check-out, Cámara + USB + Conteo en Producción).

import { API_RESERVAS, fetchAdmin } from '../core/apiClient.js';
import { escapeHtml, formatearFechaHora, badgeEstadoEstadia, reproducirBeep, showToast, svgIcon } from '../core/utils.js';
import { exportarReporteExcelProfesional } from '../services/excelReportService.js';

let qrScannerInst = null;
let qrCamaraActiva = false;
let qrUltimoTexto = '';
let qrUltimoTs = 0;
let qrHistorialCache = [];

export async function detenerCamaraQr() {
  if (qrScannerInst && qrCamaraActiva) {
    try {
      await qrScannerInst.stop();
      qrScannerInst.clear();
    } catch (e) {}
  }
  qrCamaraActiva = false;
  qrScannerInst = null;
  const btnStart = document.getElementById('btnQrCamStart');
  const btnStop = document.getElementById('btnQrCamStop');
  if (btnStart) btnStart.style.display = 'inline-flex';
  if (btnStop) btnStop.style.display = 'none';
}

export async function iniciarCamaraQr() {
  const readerEl = document.getElementById('qrReaderBox');
  const statusEl = document.getElementById('qrScanFeedback');
  if (!readerEl) return;
  if (typeof window.Html5Qrcode === 'undefined') {
    if (statusEl) statusEl.innerHTML = '<div class="qr-alert err">La librería de cámara QR no pudo cargarse. Use el ingreso manual o lector USB.</div>';
    return;
  }

  await detenerCamaraQr();
  qrScannerInst = new window.Html5Qrcode('qrReaderBox');
  const btnStart = document.getElementById('btnQrCamStart');
  const btnStop = document.getElementById('btnQrCamStop');

  try {
    await qrScannerInst.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      decodedText => {
        const ahora = Date.now();
        if (decodedText === qrUltimoTexto && ahora - qrUltimoTs < 3000) return;
        qrUltimoTexto = decodedText;
        qrUltimoTs = ahora;
        procesarLecturaQr(decodedText, 'QR_CAMARA');
      },
      () => {}
    );
    qrCamaraActiva = true;
    if (btnStart) btnStart.style.display = 'none';
    if (btnStop) btnStop.style.display = 'inline-flex';
  } catch (err) {
    qrCamaraActiva = false;
    if (statusEl) {
      statusEl.innerHTML = `<div class="qr-alert err">No se pudo acceder a la cámara (${escapeHtml(err?.message || 'permiso denegado')}). Puede usar lector USB o ingreso manual.</div>`;
    }
  }
}

export async function renderQrScanner() {
  document.getElementById('dashTitulo').textContent = 'Control QR · Check-in y Check-out en Producción';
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

        <div id="qrReaderBox" class="qr-reader-box"></div>

        <div class="qr-cam-actions">
          <button type="button" class="btn btn-primario btn-ico-inline" id="btnQrCamStart">${svgIcon('camera')} Activar Cámara QR</button>
          <button type="button" class="btn-sm btn-cancelar btn-ico-inline" id="btnQrCamStop" style="display:none;padding:12px 20px;">${svgIcon('stop')} Detener Cámara</button>
        </div>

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

        <div id="qrScanFeedback"></div>
      </div>

      <div class="qr-panel-card">
        <div class="qr-panel-head">
          <div>
            <h3>Huéspedes Alojados Ahora (In-House)</h3>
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
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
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
      fb.innerHTML = `<div class="qr-alert err">${escapeHtml(data.error || 'QR inválido.')}</div>`;
      return;
    }
    const r = data.reserva;
    reproducirBeep(data.valida);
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
        ${!data.bloqueado ? `<div style="margin-top:12px;"><button type="button" class="btn btn-primario" id="btnConfirmPreviewScan">Confirmar ${data.siguienteAccion === 'CHECK_IN' ? 'CHECK-IN' : 'CHECK-OUT'}</button></div>` : ''}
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
      if (fb) {
        if (data.requiereCobroEfectivo) {
          const montoFmt = Number(data.montoCobrar || data.reserva?.total || 0).toFixed(2);
          fb.innerHTML = `
            <div class="qr-alert warn">
              <b>Cobro en efectivo requerido:</b> ${escapeHtml(data.error)}
              <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primario btn-ico-inline" id="btnForceCobroCheckin">${svgIcon('check')} Cobré S/ ${montoFmt} · Confirmar y Hacer Check-in</button>
              </div>
            </div>
          `;
          document.getElementById('btnForceCobroCheckin')?.addEventListener('click', () => {
            ejecutarEscaneoQrBackend(codigoQr, 'CHECK_IN', metodoEscaneo, true);
          });
        } else {
          fb.innerHTML = `
            <div class="qr-alert warn">
              <b>Atención:</b> ${escapeHtml(data.error)}
              <div style="margin-top:10px;"><button type="button" class="btn-sm btn-cancelar" id="btnForceCheckoutQr">Sí, confirmar Check-out ahora</button></div>
            </div>
          `;
          document.getElementById('btnForceCheckoutQr')?.addEventListener('click', () => {
            ejecutarEscaneoQrBackend(codigoQr, 'CHECK_OUT', metodoEscaneo, true);
          });
        }
      }
      return;
    }

    if (!res.ok) {
      reproducirBeep(false);
      if (fb) fb.innerHTML = `<div class="qr-alert err">${escapeHtml(data.error || 'No se pudo registrar el escaneo.')}</div>`;
      return;
    }

    reproducirBeep(true);
    showToast(data.mensaje || 'Escaneo registrado.', 'ok');
    const obsInp = document.getElementById('qrObservacionInput');
    if (obsInp) obsInp.value = '';
    if (fb) {
      fb.innerHTML = `<div class="qr-alert ok"><b>${data.accionEjecutada === 'CHECK_IN' ? '✓ CHECK-IN REGISTRADO' : '✔ CHECK-OUT COMPLETADO'}:</b> ${escapeHtml(data.mensaje)}</div>`;
    }
    if (data.resumen) pintarResumenQr(data.resumen);
    const resHist = await fetchAdmin(API_RESERVAS + '/api/checkin-out/historial');
    if (resHist.ok) {
      qrHistorialCache = await resHist.json();
      pintarHistorialQr(qrHistorialCache);
    }
  } catch (e) {
    if (e.message !== '401' && fb) fb.innerHTML = '<div class="qr-alert err">Error de red al procesar el escaneo QR.</div>';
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
