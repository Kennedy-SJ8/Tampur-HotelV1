// SRP: Generador profesional de Reportes Excel (.xlsx) para Producción.
// Crea un libro multi-hoja con Dashboard Ejecutivo (KPIs con fórmulas vivas + gráficos PNG HD),
// Reservas, Pagos y Vouchers, Ocupación 4 Pisos y Bitácora QR.

import { API_RESERVAS, API_BACKOFFICE, fetchAdmin, getAdminProfile } from '../core/apiClient.js';
import { formatearFechaHora, showToast } from '../core/utils.js';
import { habitacionesActuales } from './hotelCatalog.js';

const EXCELJS_CDN = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const CURRENCY_FMT = '"S/ "#,##0.00';
const PCT_FMT = '0.0%';
const INT_FMT = '#,##0';

const PALETTE = {
  forestDark: 'FF092C20',
  forestMid: 'FF0D3D2D',
  emerald: 'FF059669',
  emeraldBright: 'FF10B981',
  mintSoft: 'FFECFDF5',
  mintBorder: 'FFA7F3D0',
  surface: 'FFF6F8F6',
  white: 'FFFFFFFF',
  ink: 'FF0B1914',
  muted: 'FF55665E',
  border: 'FFD8E2DC',
  amberBg: 'FFFEF3C7',
  amberText: 'FFB45309',
  roseBg: 'FFFFE4E6',
  roseText: 'FFBE123C',
  blueBg: 'FFDBEAFE',
  blueText: 'FF1D4ED8',
  purpleBg: 'FFF3E8FF',
  purpleText: 'FF7B2D8E',
  tealBg: 'FFCCFBF1',
  tealText: 'FF0F766E',
  slateBg: 'FFF1F5F9',
  slateText: 'FF475569'
};

/** Protege cualquier celda de texto contra Excel Formula Injection (=, +, -, @, tab). */
export function sanitizeExcelCell(val) {
  if (val === null || val === undefined) return '';
  const s = String(val).replace(/\r?\n/g, ' ').trim();
  if (!s) return '';
  const first = s[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t') {
    return "'" + s;
  }
  return s;
}

/** Calcula agregaciones deterministas para gráficos HD del Dashboard (testeable en Node). */
export function calcularMetricasReporte(reservas = [], habitaciones = [], pagos = []) {
  const rs = Array.isArray(reservas) ? reservas : [];
  const habs = Array.isArray(habitaciones) ? habitaciones : [];
  const pgs = Array.isArray(pagos) ? pagos : [];

  const categorias = ['Simple', 'Matrimonial', 'Queen', 'King'];
  const porCategoria = categorias.map(cat => {
    const items = rs.filter(r => String(r.tipoHabitacion || '').toLowerCase() === cat.toLowerCase());
    const conf = items.filter(r => r.estado === 'Confirmada');
    const pend = items.filter(r => r.estado === 'Pendiente');
    return {
      categoria: cat,
      reservas: items.length,
      noches: items.reduce((s, r) => s + Number(r.noches || 0), 0),
      confirmado: conf.reduce((s, r) => s + Number(r.total || 0), 0),
      pendiente: pend.reduce((s, r) => s + Number(r.total || 0), 0)
    };
  });

  const metodos = [
    { key: 'yape', label: 'Yape' },
    { key: 'plin', label: 'Plin' },
    { key: 'transferencia', label: 'Transferencia' },
    { key: 'interbancaria', label: 'Interbancaria (CCI)' },
    { key: 'efectivo', label: 'Efectivo' }
  ];
  const porMetodo = metodos.map(m => {
    const items = rs.filter(r => String(r.metodoPago || 'efectivo').toLowerCase() === m.key);
    const conf = items.filter(r => r.estado === 'Confirmada');
    return {
      metodo: m.label,
      key: m.key,
      cantidad: items.length,
      total: items.reduce((s, r) => s + Number(r.total || 0), 0),
      confirmado: conf.reduce((s, r) => s + Number(r.total || 0), 0)
    };
  });

  const estados = ['Confirmada', 'Pendiente', 'Cancelada'].map(est => {
    const items = rs.filter(r => r.estado === est);
    return {
      estado: est,
      cantidad: items.length,
      monto: items.reduce((s, r) => s + Number(r.total || 0), 0)
    };
  });

  const porPiso = [1, 2, 3, 4].map(piso => {
    const delPiso = habs.filter(h => Number(h.piso) === piso);
    const ocupadas = delPiso.filter(h => h.estado === 'Ocupada').length;
    const libres = delPiso.filter(h => h.estado === 'Libre').length;
    const limpieza = delPiso.filter(h => h.estado === 'Limpieza').length;
    return {
      piso,
      total: delPiso.length,
      ocupadas,
      libres,
      limpieza,
      pct: delPiso.length ? ocupadas / delPiso.length : 0
    };
  });

  const confirmadas = rs.filter(r => r.estado === 'Confirmada');
  const ingresosConfirmados = confirmadas.reduce((s, r) => s + Number(r.total || 0), 0);
  const nochesConfirmadas = confirmadas.reduce((s, r) => s + Number(r.noches || 0), 0);
  const ingresosPendientes = rs.filter(r => r.estado === 'Pendiente').reduce((s, r) => s + Number(r.total || 0), 0);

  return {
    totalReservas: rs.length,
    ingresosConfirmados,
    ingresosPendientes,
    adr: nochesConfirmadas > 0 ? ingresosConfirmados / nochesConfirmadas : 0,
    tasaConfirmacion: rs.length > 0 ? confirmadas.length / rs.length : 0,
    alojadosQr: rs.filter(r => String(r.estadoEstadia || '').toUpperCase() === 'CHECKED_IN').length,
    totalPagos: pgs.length,
    porCategoria,
    porMetodo,
    estados,
    porPiso
  };
}

function cargarExcelJs() {
  if (typeof window !== 'undefined' && window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = EXCELJS_CDN;
    script.async = true;
    script.onload = () => (window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('ExcelJS no disponible')));
    script.onerror = () => reject(new Error('No se pudo cargar la librería ExcelJS.'));
    document.head.appendChild(script);
  });
}

function getFechaPeruStr() {
  try {
    return new Intl.DateTimeFormat('es-PE', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date());
  } catch (e) {
    return new Date().toISOString().replace('T', ' ').slice(0, 16);
  }
}

function borderThin(color = PALETTE.border) {
  const side = { style: 'thin', color: { argb: color } };
  return { top: side, left: side, bottom: side, right: side };
}

function styleBanner(ws, lastColLetter, titulo, subtitulo) {
  ws.mergeCells(`A1:${lastColLetter}1`);
  ws.mergeCells(`A2:${lastColLetter}2`);
  const r1 = ws.getRow(1);
  const r2 = ws.getRow(2);
  r1.height = 30;
  r2.height = 20;

  const c1 = ws.getCell('A1');
  c1.value = titulo;
  c1.font = { name: 'Calibri', size: 15, bold: true, color: { argb: PALETTE.white } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const c2 = ws.getCell('A2');
  c2.value = subtitulo;
  c2.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFA7F3D0' } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestMid } };
  c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.getRow(3).height = 10;
}

function styleTableHeader(row, colCount) {
  row.height = 26;
  for (let i = 1; i <= colCount; i++) {
    const cell = row.getCell(i);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = borderThin(PALETTE.forestMid);
  }
}

function applyBadgeStyle(cell, kind) {
  const styles = {
    ok: { bg: PALETTE.mintSoft, fg: PALETTE.emerald },
    warn: { bg: PALETTE.amberBg, fg: PALETTE.amberText },
    err: { bg: PALETTE.roseBg, fg: PALETTE.roseText },
    info: { bg: PALETTE.blueBg, fg: PALETTE.blueText },
    yape: { bg: PALETTE.purpleBg, fg: PALETTE.purpleText },
    plin: { bg: PALETTE.tealBg, fg: PALETTE.tealText },
    neutral: { bg: PALETTE.slateBg, fg: PALETTE.slateText }
  };
  const st = styles[kind] || styles.neutral;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
  cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: st.fg } };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

/** Genera gráfico de barras agrupadas (Ingresos Confirmados vs Pendientes por Categoría) en PNG HD. */
function renderChartCategoriasPng(metricas) {
  if (typeof document === 'undefined') return null;
  const w = 1040, h = 520;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Fondo blanco con borde redondeado sutil
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#D8E2DC';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Encabezado del gráfico
  ctx.fillStyle = '#092C20';
  ctx.font = 'bold 26px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Ingresos por Categoría de Habitación (S/)', 36, 50);
  ctx.fillStyle = '#55665E';
  ctx.font = '17px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Comparativo de ingresos confirmados frente a reservas pendientes', 36, 78);

  // Leyenda
  ctx.fillStyle = '#059669';
  ctx.fillRect(w - 340, 32, 18, 18);
  ctx.fillStyle = '#0B1914';
  ctx.font = 'bold 16px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Confirmado', w - 314, 47);

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(w - 190, 32, 18, 18);
  ctx.fillStyle = '#0B1914';
  ctx.fillText('Pendiente', w - 164, 47);

  const cats = metricas.porCategoria;
  const maxVal = Math.max(100, ...cats.flatMap(c => [c.confirmado, c.pendiente]));
  const niceMax = Math.ceil(maxVal / 100) * 100;

  const left = 96, right = w - 40, top = 115, bottom = h - 72;
  const plotW = right - left, plotH = bottom - top;

  // Grilla horizontal
  ctx.strokeStyle = '#E6EFEA';
  ctx.lineWidth = 1.5;
  ctx.font = '15px "Segoe UI", Calibri, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const val = (niceMax / 4) * i;
    const y = bottom - (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillText(`S/ ${Math.round(val).toLocaleString('en-US')}`, left - 12, y + 5);
  }

  // Barras agrupadas
  const groupW = plotW / cats.length;
  const barW = Math.min(62, groupW * 0.28);
  cats.forEach((c, idx) => {
    const cx = left + groupW * idx + groupW / 2;

    const hConf = (c.confirmado / niceMax) * plotH;
    const xConf = cx - barW - 6;
    const yConf = bottom - hConf;
    ctx.fillStyle = '#059669';
    ctx.fillRect(xConf, yConf, barW, Math.max(2, hConf));

    const hPend = (c.pendiente / niceMax) * plotH;
    const xPend = cx + 6;
    const yPend = bottom - hPend;
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(xPend, yPend, barW, Math.max(2, hPend));

    // Etiquetas sobre cada barra
    ctx.textAlign = 'center';
    ctx.font = 'bold 14px "Segoe UI", Calibri, sans-serif';
    if (c.confirmado > 0) {
      ctx.fillStyle = '#047857';
      ctx.fillText(`S/ ${Math.round(c.confirmado).toLocaleString('en-US')}`, xConf + barW / 2, yConf - 8);
    }
    if (c.pendiente > 0) {
      ctx.fillStyle = '#B45309';
      ctx.fillText(`S/ ${Math.round(c.pendiente).toLocaleString('en-US')}`, xPend + barW / 2, yPend - 8);
    }

    // Nombre categoría eje X
    ctx.fillStyle = '#0B1914';
    ctx.font = 'bold 17px "Segoe UI", Calibri, sans-serif';
    ctx.fillText(c.categoria, cx, bottom + 28);
    ctx.fillStyle = '#64748B';
    ctx.font = '14px "Segoe UI", Calibri, sans-serif';
    ctx.fillText(`${c.reservas} res. · ${c.noches} noch.`, cx, bottom + 50);
  });

  return canvas.toDataURL('image/png');
}

/** Genera gráfico Donut de Métodos de Pago + Barras de Ocupación por Piso en PNG HD. */
function renderChartMixYOcupacionPng(metricas) {
  if (typeof document === 'undefined') return null;
  const w = 1040, h = 520;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#D8E2DC';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Mitad Izquierda: Donut Métodos de Pago
  ctx.fillStyle = '#092C20';
  ctx.font = 'bold 24px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Mix de Pagos (Monto Total)', 34, 48);

  const colors = { yape: '#7B2D8E', plin: '#00A896', efectivo: '#475569' };
  const totalPago = metricas.porMetodo.reduce((s, m) => s + m.total, 0);
  const cx = 240, cy = 245, rOuter = 128, rInner = 74;

  if (totalPago <= 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
  } else {
    let start = -Math.PI / 2;
    metricas.porMetodo.forEach(m => {
      if (m.total <= 0) return;
      const angle = (m.total / totalPago) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rOuter, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = colors[m.key] || '#059669';
      ctx.fill();
      start += angle;
    });
  }

  // Hueco central donut
  ctx.beginPath();
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = 'bold 14px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('TOTAL', cx, cy - 8);
  ctx.fillStyle = '#092C20';
  ctx.font = 'bold 21px "Segoe UI", Calibri, sans-serif';
  ctx.fillText(`S/ ${Math.round(totalPago).toLocaleString('en-US')}`, cx, cy + 20);

  // Leyenda inferior del donut
  ctx.textAlign = 'left';
  metricas.porMetodo.forEach((m, i) => {
    const lx = 44 + i * 148;
    const ly = 420;
    const pct = totalPago > 0 ? Math.round((m.total / totalPago) * 100) : 0;
    ctx.fillStyle = colors[m.key];
    ctx.fillRect(lx, ly, 16, 16);
    ctx.fillStyle = '#0B1914';
    ctx.font = 'bold 16px "Segoe UI", Calibri, sans-serif';
    ctx.fillText(`${m.metodo} (${pct}%)`, lx + 24, ly + 14);
    ctx.fillStyle = '#64748B';
    ctx.font = '14px "Segoe UI", Calibri, sans-serif';
    ctx.fillText(`S/ ${Math.round(m.total).toLocaleString('en-US')}`, lx + 24, ly + 36);
  });

  // Separador vertical
  ctx.strokeStyle = '#E6EFEA';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(510, 32);
  ctx.lineTo(510, h - 32);
  ctx.stroke();

  // Mitad Derecha: Ocupación por Piso (Barras horizontales)
  ctx.fillStyle = '#092C20';
  ctx.font = 'bold 24px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Ocupación en Vivo por Piso', 548, 48);
  ctx.fillStyle = '#55665E';
  ctx.font = '16px "Segoe UI", Calibri, sans-serif';
  ctx.fillText('Distribución actual de las 20 habitaciones', 548, 76);

  const barLeft = 548, barMaxW = 440;
  metricas.porPiso.forEach((p, idx) => {
    const y = 132 + idx * 88;
    const pctNum = Math.round(p.pct * 100);
    ctx.fillStyle = '#0B1914';
    ctx.font = 'bold 18px "Segoe UI", Calibri, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Piso ${p.piso}  (${p.ocupadas}/${p.total} ocupadas · ${p.libres} libres)`, barLeft, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#059669';
    ctx.fillText(`${pctNum}%`, barLeft + barMaxW, y);

    // Track
    ctx.fillStyle = '#ECF1ED';
    ctx.fillRect(barLeft, y + 14, barMaxW, 24);

    // Fill
    ctx.fillStyle = pctNum >= 80 ? '#092C20' : '#10B981';
    ctx.fillRect(barLeft, y + 14, Math.max(6, (barMaxW * pctNum) / 100), 24);
  });

  return canvas.toDataURL('image/png');
}

/** Construye todas las hojas del libro ExcelJS con estilos de producción y fórmulas vivas. */
export async function construirLibroExcel(ExcelJS, { reservas = [], pagos = [], habitaciones = [], historialQr = [], operador = 'admin', rol = 'SUPERADMIN', incluirGraficos = true }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hotel Támpur PMS';
  wb.lastModifiedBy = operador;
  wb.created = new Date();
  wb.modified = new Date();
  wb.properties.date1904 = false;

  const fechaStr = getFechaPeruStr();
  const metricas = calcularMetricasReporte(reservas, habitaciones, pagos);

  // ════════════════════════════════════════════════════════════════════════
  // HOJA 1: DASHBOARD EJECUTIVO
  // ════════════════════════════════════════════════════════════════════════
  const wsDash = wb.addWorksheet('Dashboard Ejecutivo', {
    properties: { tabColor: { argb: PALETTE.emerald } },
    views: [{ showGridLines: false }]
  });
  wsDash.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  // Anchos balanceados (Cols A..M) para evitar ### en moneda y alinear gráficos HD
  const dashWidths = [3, 22, 14, 14, 18, 18, 3, 20, 14, 18, 18, 18, 3];
  dashWidths.forEach((w, i) => { wsDash.getColumn(i + 1).width = w; });

  styleBanner(
    wsDash, 'L',
    'HOTEL TÁMPUR · DASHBOARD EJECUTIVO DE OPERACIÓN E INGRESOS',
    `San Mateo, Huarochirí (3,200 msnm)  |  Generado: ${fechaStr} (Hora Perú)  |  Operador: ${operador} (${rol})`
  );

  // Rango real de filas en hojas de datos para fórmulas dinámicas
  const resStart = 5;
  const resEnd = Math.max(resStart, resStart + reservas.length - 1);
  const habStart = 5;
  const habEnd = Math.max(habStart, habStart + habitaciones.length - 1);

  // ── Fila 4–6: 6 Tarjetas KPI Ejecutivas con Fórmulas Vivas + resultados precalculados ──
  const kpiCards = [
    {
      cols: ['B', 'C'], label: 'TOTAL RESERVAS',
      formula: reservas.length ? `COUNTA(Reservas!A${resStart}:A${resEnd})` : null,
      fallback: metricas.totalReservas, numFmt: INT_FMT, accent: PALETTE.forestDark, bg: PALETTE.surface
    },
    {
      cols: ['D', 'E'], label: 'INGRESOS CONFIRMADOS',
      formula: reservas.length ? `SUMIF(Reservas!K${resStart}:K${resEnd},"Confirmada",Reservas!I${resStart}:I${resEnd})` : null,
      fallback: metricas.ingresosConfirmados, numFmt: CURRENCY_FMT, accent: PALETTE.emerald, bg: PALETTE.mintSoft
    },
    {
      cols: ['F', 'F'], label: 'POR COBRAR',
      formula: reservas.length ? `SUMIF(Reservas!K${resStart}:K${resEnd},"Pendiente",Reservas!I${resStart}:I${resEnd})` : null,
      fallback: metricas.ingresosPendientes, numFmt: CURRENCY_FMT, accent: PALETTE.amberText, bg: PALETTE.amberBg
    },
    {
      cols: ['H', 'I'], label: 'TARIFA PROM. / NOCHE',
      formula: reservas.length ? `IFERROR(SUMIF(Reservas!K${resStart}:K${resEnd},"Confirmada",Reservas!I${resStart}:I${resEnd})/SUMIF(Reservas!K${resStart}:K${resEnd},"Confirmada",Reservas!H${resStart}:H${resEnd}),0)` : null,
      fallback: metricas.adr, numFmt: CURRENCY_FMT, accent: PALETTE.forestMid, bg: PALETTE.surface
    },
    {
      cols: ['J', 'K'], label: 'TASA DE CONFIRMACIÓN',
      formula: reservas.length ? `IFERROR(COUNTIF(Reservas!K${resStart}:K${resEnd},"Confirmada")/COUNTA(Reservas!A${resStart}:A${resEnd}),0)` : null,
      fallback: metricas.tasaConfirmacion, numFmt: PCT_FMT, accent: PALETTE.emeraldBright, bg: PALETTE.mintSoft
    },
    {
      cols: ['L', 'L'], label: 'EN HOTEL (QR)',
      formula: reservas.length ? `COUNTIF(Reservas!L${resStart}:L${resEnd},"CHECKED_IN")` : null,
      fallback: metricas.alojadosQr, numFmt: INT_FMT, accent: PALETTE.blueText, bg: PALETTE.blueBg
    }
  ];

  wsDash.getRow(4).height = 20;
  wsDash.getRow(5).height = 34;
  wsDash.getRow(6).height = 10;

  kpiCards.forEach(k => {
    const [c1, c2] = k.cols;
    if (c1 !== c2) {
      wsDash.mergeCells(`${c1}4:${c2}4`);
      wsDash.mergeCells(`${c1}5:${c2}5`);
    }
    const lblCell = wsDash.getCell(`${c1}4`);
    lblCell.value = k.label;
    lblCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: PALETTE.muted } };
    lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
    lblCell.alignment = { vertical: 'bottom', horizontal: 'center' };
    lblCell.border = {
      top: { style: 'medium', color: { argb: k.accent } },
      left: { style: 'thin', color: { argb: PALETTE.border } },
      right: { style: 'thin', color: { argb: PALETTE.border } }
    };

    const valCell = wsDash.getCell(`${c1}5`);
    valCell.value = k.formula ? { formula: k.formula, result: k.fallback } : k.fallback;
    valCell.numFmt = k.numFmt;
    valCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: k.accent } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
    valCell.alignment = { vertical: 'middle', horizontal: 'center' };
    valCell.border = {
      bottom: { style: 'thin', color: { argb: PALETTE.border } },
      left: { style: 'thin', color: { argb: PALETTE.border } },
      right: { style: 'thin', color: { argb: PALETTE.border } }
    };
  });

  // ── Sección Izquierda (Filas 7–13, Cols B–F): Ingresos por Categoría ──
  wsDash.mergeCells('B7:F7');
  const secCat = wsDash.getCell('B7');
  secCat.value = 'RESUMEN POR CATEGORÍA DE HABITACIÓN';
  secCat.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.forestDark } };
  wsDash.getRow(7).height = 24;

  const catHeaders = ['Categoría', 'Reservas', 'Noches', 'Ingresos Conf.', '% Part.'];
  wsDash.getRow(8).height = 24;
  catHeaders.forEach((h, i) => {
    const cell = wsDash.getRow(8).getCell(2 + i);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
    cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
    cell.border = borderThin(PALETTE.forestMid);
  });

  ['Simple', 'Matrimonial', 'Queen', 'King'].forEach((cat, idx) => {
    const rIdx = 9 + idx;
    const row = wsDash.getRow(rIdx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;

    const cCat = row.getCell(2);
    cCat.value = cat;
    cCat.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.ink } };

    const cRes = row.getCell(3);
    cRes.value = reservas.length ? { formula: `COUNTIF(Reservas!$F$${resStart}:$F$${resEnd},B${rIdx})` } : 0;
    cRes.numFmt = INT_FMT;

    const cNoc = row.getCell(4);
    cNoc.value = reservas.length ? { formula: `SUMIF(Reservas!$F$${resStart}:$F$${resEnd},B${rIdx},Reservas!$H$${resStart}:$H$${resEnd})` } : 0;
    cNoc.numFmt = INT_FMT;

    const cIng = row.getCell(5);
    cIng.value = reservas.length ? { formula: `SUMIFS(Reservas!$I$${resStart}:$I$${resEnd},Reservas!$F$${resStart}:$F$${resEnd},B${rIdx},Reservas!$K$${resStart}:$K$${resEnd},"Confirmada")` } : 0;
    cIng.numFmt = CURRENCY_FMT;

    const cPct = row.getCell(6);
    cPct.value = { formula: `IFERROR(E${rIdx}/$E$13,0)` };
    cPct.numFmt = PCT_FMT;

    for (let col = 2; col <= 6; col++) {
      const cell = row.getCell(col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      if (col > 2) {
        cell.font = { name: 'Calibri', size: 10, color: { argb: PALETTE.ink } };
        cell.alignment = { vertical: 'middle', horizontal: col === 5 ? 'right' : 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }
  });

  // Fila Total Categorías (Row 13)
  const rowCatTot = wsDash.getRow(13);
  rowCatTot.height = 24;
  rowCatTot.getCell(2).value = 'TOTAL';
  rowCatTot.getCell(3).value = { formula: 'SUM(C9:C12)' };
  rowCatTot.getCell(3).numFmt = INT_FMT;
  rowCatTot.getCell(4).value = { formula: 'SUM(D9:D12)' };
  rowCatTot.getCell(4).numFmt = INT_FMT;
  rowCatTot.getCell(5).value = { formula: 'SUM(E9:E12)' };
  rowCatTot.getCell(5).numFmt = CURRENCY_FMT;
  rowCatTot.getCell(6).value = { formula: 'SUM(F9:F12)' };
  rowCatTot.getCell(6).numFmt = PCT_FMT;
  for (let col = 2; col <= 6; col++) {
    const cell = rowCatTot.getCell(col);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
    cell.border = borderThin(PALETTE.mintBorder);
    cell.alignment = { vertical: 'middle', horizontal: col === 2 ? 'left' : (col === 5 ? 'right' : 'center') };
  }

  // ── Sección Derecha Superior (Filas 7–12, Cols H–L): Métodos de Pago ──
  wsDash.mergeCells('H7:L7');
  const secMet = wsDash.getCell('H7');
  secMet.value = 'DESGLOSE POR MÉTODO DE PAGO (YAPE / PLIN / EFECTIVO)';
  secMet.font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.forestDark } };

  ['Método', 'Reservas', 'Total Reportado', 'Confirmado', '% Mix'].forEach((h, i) => {
    const cell = wsDash.getRow(8).getCell(8 + i);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
    cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
    cell.border = borderThin(PALETTE.forestMid);
  });

  ['YAPE', 'PLIN', 'EFECTIVO'].forEach((met, idx) => {
    const rIdx = 9 + idx;
    const row = wsDash.getRow(rIdx);
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;

    row.getCell(8).value = met;
    row.getCell(9).value = reservas.length ? { formula: `COUNTIF(Reservas!$J$${resStart}:$J$${resEnd},H${rIdx})` } : 0;
    row.getCell(9).numFmt = INT_FMT;
    row.getCell(10).value = reservas.length ? { formula: `SUMIF(Reservas!$J$${resStart}:$J$${resEnd},H${rIdx},Reservas!$I$${resStart}:$I$${resEnd})` } : 0;
    row.getCell(10).numFmt = CURRENCY_FMT;
    row.getCell(11).value = reservas.length ? { formula: `SUMIFS(Reservas!$I$${resStart}:$I$${resEnd},Reservas!$J$${resStart}:$J$${resEnd},H${rIdx},Reservas!$K$${resStart}:$K$${resEnd},"Confirmada")` } : 0;
    row.getCell(11).numFmt = CURRENCY_FMT;
    row.getCell(12).value = { formula: `IFERROR(J${rIdx}/$J$12,0)` };
    row.getCell(12).numFmt = PCT_FMT;

    for (let col = 8; col <= 12; col++) {
      const cell = row.getCell(col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.font = { name: 'Calibri', size: 10, bold: col === 8, color: { argb: PALETTE.ink } };
      cell.alignment = { vertical: 'middle', horizontal: col === 8 ? 'left' : (col === 10 || col === 11 ? 'right' : 'center') };
    }
  });

  const rowMetTot = wsDash.getRow(12);
  rowMetTot.getCell(8).value = 'TOTAL';
  rowMetTot.getCell(9).value = { formula: 'SUM(I9:I11)' };
  rowMetTot.getCell(9).numFmt = INT_FMT;
  rowMetTot.getCell(10).value = { formula: 'SUM(J9:J11)' };
  rowMetTot.getCell(10).numFmt = CURRENCY_FMT;
  rowMetTot.getCell(11).value = { formula: 'SUM(K9:K11)' };
  rowMetTot.getCell(11).numFmt = CURRENCY_FMT;
  rowMetTot.getCell(12).value = { formula: 'SUM(L9:L11)' };
  rowMetTot.getCell(12).numFmt = PCT_FMT;
  for (let col = 8; col <= 12; col++) {
    const cell = rowMetTot.getCell(col);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
    cell.border = borderThin(PALETTE.mintBorder);
    cell.alignment = { vertical: 'middle', horizontal: col === 8 ? 'left' : (col === 10 || col === 11 ? 'right' : 'center') };
  }

  // ── Sección Izquierda Inferior (Filas 15–21, Cols B–F): Ocupación por Piso ──
  wsDash.getRow(14).height = 10;
  wsDash.mergeCells('B15:F15');
  wsDash.getCell('B15').value = 'OCUPACIÓN EN VIVO POR PISO (20 HABITACIONES)';
  wsDash.getCell('B15').font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.forestDark } };
  wsDash.getRow(15).height = 24;

  wsDash.getRow(16).height = 24;
  ['Piso', 'Total Hab.', 'Ocupadas', 'Libres', '% Ocup.'].forEach((h, i) => {
    const cell = wsDash.getRow(16).getCell(2 + i);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin(PALETTE.forestMid);
  });

  [1, 2, 3, 4].forEach((piso, idx) => {
    const rIdx = 17 + idx;
    const row = wsDash.getRow(rIdx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;

    row.getCell(2).value = piso;
    row.getCell(2).numFmt = '"Piso "0';
    row.getCell(3).value = habitaciones.length ? { formula: `COUNTIF('Ocupación 4 Pisos'!$A$${habStart}:$A$${habEnd},B${rIdx})` } : 0;
    row.getCell(3).numFmt = INT_FMT;
    row.getCell(4).value = habitaciones.length ? { formula: `COUNTIFS('Ocupación 4 Pisos'!$A$${habStart}:$A$${habEnd},B${rIdx},'Ocupación 4 Pisos'!$I$${habStart}:$I$${habEnd},"Ocupada")` } : 0;
    row.getCell(4).numFmt = INT_FMT;
    row.getCell(5).value = habitaciones.length ? { formula: `COUNTIFS('Ocupación 4 Pisos'!$A$${habStart}:$A$${habEnd},B${rIdx},'Ocupación 4 Pisos'!$I$${habStart}:$I$${habEnd},"Libre")` } : 0;
    row.getCell(5).numFmt = INT_FMT;
    row.getCell(6).value = { formula: `IFERROR(D${rIdx}/C${rIdx},0)` };
    row.getCell(6).numFmt = PCT_FMT;

    for (let col = 2; col <= 6; col++) {
      const cell = row.getCell(col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.font = { name: 'Calibri', size: 10, bold: col === 2 || col === 6, color: { argb: PALETTE.ink } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    }
  });

  const rowPisoTot = wsDash.getRow(21);
  rowPisoTot.height = 24;
  rowPisoTot.getCell(2).value = 'HOTEL TOTAL';
  rowPisoTot.getCell(3).value = { formula: 'SUM(C17:C20)' };
  rowPisoTot.getCell(4).value = { formula: 'SUM(D17:D20)' };
  rowPisoTot.getCell(5).value = { formula: 'SUM(E17:E20)' };
  rowPisoTot.getCell(6).value = { formula: 'IFERROR(D21/C21,0)' };
  rowPisoTot.getCell(6).numFmt = PCT_FMT;
  for (let col = 2; col <= 6; col++) {
    const cell = rowPisoTot.getCell(col);
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
    cell.border = borderThin(PALETTE.mintBorder);
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }

  // ── Sección Derecha Inferior (Filas 15–20, Cols H–L): Estado de Reservas ──
  wsDash.mergeCells('H15:L15');
  wsDash.getCell('H15').value = 'ESTADO DE RESERVAS Y FLUJO DE CHECK-IN';
  wsDash.getCell('H15').font = { name: 'Calibri', size: 11, bold: true, color: { argb: PALETTE.forestDark } };

  ['Estado', 'Cantidad', 'Monto (S/)', '% Reservas', 'Observación'].forEach((h, i) => {
    const cell = wsDash.getRow(16).getCell(8 + i);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.forestDark } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = borderThin(PALETTE.forestMid);
  });

  const estMeta = [
    { est: 'Confirmada', kind: 'ok', obs: 'Listas / en estadía' },
    { est: 'Pendiente', kind: 'warn', obs: 'Por verificar pago' },
    { est: 'Cancelada', kind: 'err', obs: 'Fechas liberadas' }
  ];
  estMeta.forEach((item, idx) => {
    const rIdx = 17 + idx;
    const row = wsDash.getRow(rIdx);
    row.getCell(8).value = item.est;
    applyBadgeStyle(row.getCell(8), item.kind);
    row.getCell(8).border = borderThin();

    row.getCell(9).value = reservas.length ? { formula: `COUNTIF(Reservas!$K$${resStart}:$K$${resEnd},H${rIdx})` } : 0;
    row.getCell(9).numFmt = INT_FMT;
    row.getCell(10).value = reservas.length ? { formula: `SUMIF(Reservas!$K$${resStart}:$K$${resEnd},H${rIdx},Reservas!$I$${resStart}:$I$${resEnd})` } : 0;
    row.getCell(10).numFmt = CURRENCY_FMT;
    row.getCell(11).value = { formula: `IFERROR(I${rIdx}/SUM($I$17:$I$19),0)` };
    row.getCell(11).numFmt = PCT_FMT;
    row.getCell(12).value = item.obs;

    for (let col = 9; col <= 12; col++) {
      const cell = row.getCell(col);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? PALETTE.surface : PALETTE.white } };
      cell.border = borderThin();
      cell.font = { name: 'Calibri', size: 10, color: { argb: col === 12 ? PALETTE.muted : PALETTE.ink } };
      cell.alignment = { vertical: 'middle', horizontal: col === 10 ? 'right' : 'center' };
    }
  });

  // ── Gráficos PNG HD Embebidos en Dashboard (Filas 23–40) ──
  if (incluirGraficos && typeof document !== 'undefined') {
    const chart1Data = renderChartCategoriasPng(metricas);
    const chart2Data = renderChartMixYOcupacionPng(metricas);
    if (chart1Data) {
      const imgId1 = wb.addImage({ base64: chart1Data, extension: 'png' });
      wsDash.addImage(imgId1, { tl: { col: 1, row: 22 }, ext: { width: 560, height: 280 } });
    }
    if (chart2Data) {
      const imgId2 = wb.addImage({ base64: chart2Data, extension: 'png' });
      wsDash.addImage(imgId2, { tl: { col: 7, row: 22 }, ext: { width: 560, height: 280 } });
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  // HOJA 2: RESERVAS (Base Maestra con AutoFilter + Fórmulas de Totales)
  // ════════════════════════════════════════════════════════════════════════
  const wsRes = wb.addWorksheet('Reservas', {
    properties: { tabColor: { argb: PALETTE.forestDark } },
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  wsRes.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  const resCols = [
    { header: 'Código', width: 14 },
    { header: 'Huésped', width: 28 },
    { header: 'Tipo Doc.', width: 11 },
    { header: 'N° Documento', width: 15 },
    { header: 'Verif. Doc.', width: 13 },
    { header: 'Categoría', width: 14 },
    { header: 'Habitación', width: 12 },
    { header: 'Noches', width: 10 },
    { header: 'Total (S/)', width: 15 },
    { header: 'Método Pago', width: 14 },
    { header: 'Estado Reserva', width: 15 },
    { header: 'Estado Estadía QR', width: 18 },
    { header: 'Llegada', width: 13 },
    { header: 'Salida', width: 13 },
    { header: 'Check-in Real', width: 18 },
    { header: 'Check-out Real', width: 18 }
  ];
  resCols.forEach((c, i) => { wsRes.getColumn(i + 1).width = c.width; });

  styleBanner(wsRes, 'P', 'HOTEL TÁMPUR · BASE MAESTRA DE RESERVAS', `Registros totales: ${reservas.length}  |  Actualizado: ${fechaStr}`);

  const hdrRes = wsRes.getRow(4);
  resCols.forEach((c, i) => { hdrRes.getCell(i + 1).value = c.header; });
  styleTableHeader(hdrRes, resCols.length);

  reservas.forEach((r, idx) => {
    const row = wsRes.getRow(resStart + idx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;
    const metodoUp = String(r.metodoPago || 'efectivo').toUpperCase();
    const estRes = r.estado || 'Pendiente';
    const estQr = estRes === 'Cancelada' ? 'CANCELADA' : String(r.estadoEstadia || 'PENDIENTE').toUpperCase();

    const vals = [
      sanitizeExcelCell(r.codigo),
      sanitizeExcelCell(r.nombre),
      sanitizeExcelCell(r.tipoDocumento || 'DNI'),
      sanitizeExcelCell(r.dni),
      r.documentoVerificado ? 'VERIFICADO' : 'Manual',
      sanitizeExcelCell(r.tipoHabitacion),
      sanitizeExcelCell(r.numeroHabitacion || 'Sin asignar'),
      Number(r.noches || 0),
      Number(r.total || 0),
      metodoUp,
      estRes,
      estQr,
      sanitizeExcelCell(r.fechaEntrada),
      sanitizeExcelCell(r.fechaSalida),
      r.checkinRealEn ? formatearFechaHora(r.checkinRealEn) : '—',
      r.checkoutRealEn ? formatearFechaHora(r.checkoutRealEn) : '—'
    ];

    vals.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, bold: i === 0, color: { argb: PALETTE.ink } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.alignment = { vertical: 'middle', horizontal: i === 1 ? 'left' : (i === 8 ? 'right' : 'center') };
    });

    row.getCell(8).numFmt = INT_FMT;
    row.getCell(9).numFmt = CURRENCY_FMT;

    if (r.documentoVerificado) applyBadgeStyle(row.getCell(5), 'ok');
    applyBadgeStyle(row.getCell(10), metodoUp === 'YAPE' ? 'yape' : (metodoUp === 'PLIN' ? 'plin' : 'neutral'));
    applyBadgeStyle(row.getCell(11), estRes === 'Confirmada' ? 'ok' : (estRes === 'Cancelada' ? 'err' : 'warn'));
    applyBadgeStyle(row.getCell(12), estQr === 'CHECKED_IN' ? 'ok' : (estQr === 'CHECKED_OUT' ? 'info' : (estQr === 'CANCELADA' ? 'err' : 'warn')));
  });

  if (reservas.length > 0) {
    wsRes.autoFilter = { from: 'A4', to: `P${resEnd}` };
    const totRow = wsRes.getRow(resEnd + 1);
    totRow.height = 25;
    totRow.getCell(1).value = 'TOTALES';
    totRow.getCell(2).value = { formula: `COUNTA(A${resStart}:A${resEnd})&" reservas"` };
    totRow.getCell(8).value = { formula: `SUM(H${resStart}:H${resEnd})` };
    totRow.getCell(8).numFmt = INT_FMT;
    totRow.getCell(9).value = { formula: `SUM(I${resStart}:I${resEnd})` };
    totRow.getCell(9).numFmt = CURRENCY_FMT;
    for (let i = 1; i <= resCols.length; i++) {
      const c = totRow.getCell(i);
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
      c.border = borderThin(PALETTE.mintBorder);
      c.alignment = { vertical: 'middle', horizontal: i === 9 ? 'right' : (i === 2 ? 'left' : 'center') };
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  // HOJA 3: PAGOS Y VOUCHERS
  // ════════════════════════════════════════════════════════════════════════
  const wsPag = wb.addWorksheet('Pagos y Vouchers', {
    properties: { tabColor: { argb: 'FF7B2D8E' } },
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  wsPag.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  const pagCols = [
    { header: 'Voucher', width: 16 },
    { header: 'Código Reserva', width: 15 },
    { header: 'Método', width: 13 },
    { header: 'Monto (S/)', width: 15 },
    { header: 'N° Operación', width: 18 },
    { header: 'Captura', width: 12 },
    { header: 'Estado Pago', width: 20 },
    { header: 'Verificado Por', width: 18 },
    { header: 'Fecha Verificación', width: 19 },
    { header: 'Fecha Reporte', width: 19 }
  ];
  pagCols.forEach((c, i) => { wsPag.getColumn(i + 1).width = c.width; });
  styleBanner(wsPag, 'J', 'HOTEL TÁMPUR · CONCILIACIÓN DE PAGOS Y VOUCHERS (YAPE / PLIN 920 755 995)', `Movimientos registrados: ${pagos.length}  |  Actualizado: ${fechaStr}`);

  const hdrPag = wsPag.getRow(4);
  pagCols.forEach((c, i) => { hdrPag.getCell(i + 1).value = c.header; });
  styleTableHeader(hdrPag, pagCols.length);

  pagos.forEach((p, idx) => {
    const row = wsPag.getRow(5 + idx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;
    const metodoUp = String(p.metodo || 'efectivo').toUpperCase();
    const estUp = String(p.estado || 'PENDIENTE').toUpperCase();

    const vals = [
      sanitizeExcelCell(p.voucher || '—'),
      sanitizeExcelCell(p.codigoReserva || '—'),
      metodoUp,
      Number(p.monto || 0),
      sanitizeExcelCell(p.numeroOperacion || '—'),
      p.tieneImagen ? 'Adjunta' : 'Sin foto',
      estUp,
      sanitizeExcelCell(p.verificadoPor || '—'),
      p.verificadoEn ? formatearFechaHora(p.verificadoEn) : '—',
      p.creadoEn ? formatearFechaHora(p.creadoEn) : '—'
    ];

    vals.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, bold: i === 0 || i === 1, color: { argb: PALETTE.ink } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.alignment = { vertical: 'middle', horizontal: i === 3 ? 'right' : 'center' };
    });

    row.getCell(4).numFmt = CURRENCY_FMT;
    applyBadgeStyle(row.getCell(3), metodoUp === 'YAPE' ? 'yape' : (metodoUp === 'PLIN' ? 'plin' : 'neutral'));
    applyBadgeStyle(row.getCell(7), estUp.includes('APROBADO') ? 'ok' : (estUp === 'RECHAZADO' ? 'err' : 'warn'));
  });

  if (pagos.length > 0) {
    const pagEnd = 4 + pagos.length;
    wsPag.autoFilter = { from: 'A4', to: `J${pagEnd}` };
    const totP = wsPag.getRow(pagEnd + 1);
    totP.height = 25;
    totP.getCell(1).value = 'TOTAL PAGOS';
    totP.getCell(2).value = { formula: `COUNTA(A5:A${pagEnd})&" registros"` };
    totP.getCell(4).value = { formula: `SUM(D5:D${pagEnd})` };
    totP.getCell(4).numFmt = CURRENCY_FMT;
    for (let i = 1; i <= pagCols.length; i++) {
      const c = totP.getCell(i);
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
      c.border = borderThin(PALETTE.mintBorder);
      c.alignment = { vertical: 'middle', horizontal: i === 4 ? 'right' : 'center' };
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  // HOJA 4: OCUPACIÓN 4 PISOS (20 Habitaciones)
  // ════════════════════════════════════════════════════════════════════════
  const wsHab = wb.addWorksheet('Ocupación 4 Pisos', {
    properties: { tabColor: { argb: PALETTE.forestMid } },
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  wsHab.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  const habCols = [
    { header: 'Piso', width: 9 },
    { header: 'Habitación', width: 12 },
    { header: 'Categoría', width: 14 },
    { header: 'Ala', width: 11 },
    { header: 'Vista', width: 22 },
    { header: 'Área (m²)', width: 11 },
    { header: 'Capacidad', width: 11 },
    { header: 'Tarifa/Noche', width: 15 },
    { header: 'Estado Actual', width: 15 },
    { header: 'Limpieza Hoy', width: 19 },
    { header: 'Huésped / Empresa Actual', width: 28 },
    { header: 'Doc. Huésped (DNI/RUC/Extr.)', width: 24 },
    { header: 'Reserva Activa', width: 15 }
  ];
  habCols.forEach((c, i) => { wsHab.getColumn(i + 1).width = c.width; });
  styleBanner(wsHab, 'M', 'HOTEL TÁMPUR · INVENTARIO Y OCUPACIÓN POR PISOS (20 HABITACIONES)', `Actualizado: ${fechaStr}`);

  const hdrHab = wsHab.getRow(4);
  habCols.forEach((c, i) => { hdrHab.getCell(i + 1).value = c.header; });
  styleTableHeader(hdrHab, habCols.length);

  habitaciones.forEach((h, idx) => {
    const row = wsHab.getRow(habStart + idx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;
    const estH = h.estado || 'Libre';
    const limpH = h.limpieza === 'bloqueada'
      ? 'Bloqueada (Ocupada)'
      : (h.limpieza === 'limpiada' ? 'Limpia' : (h.limpieza === 'pendiente' ? 'Pendiente' : '—'));

    // Cruzar con reservas vivas para asegurar nombre + tipo/número de documento (DNI, RUC, Pasaporte, CE)
    const habIdStr = String(h.numero || h.id || '').toUpperCase();
    const resMatch = reservas.find(r =>
      r.estado !== 'Cancelada' &&
      ((h.codigoReservaActual && r.codigo === h.codigoReservaActual) ||
       (String(r.numeroHabitacion || '').toUpperCase() === habIdStr && String(r.estadoEstadia || '').toUpperCase() === 'CHECKED_IN'))
    ) || reservas.find(r =>
      r.estado === 'Confirmada' &&
      String(r.estadoEstadia || '').toUpperCase() !== 'CHECKED_OUT' &&
      String(r.numeroHabitacion || '').toUpperCase() === habIdStr
    );

    const huespedNom = h.huespedActual || resMatch?.nombre || '—';
    const docTipo = h.tipoDocumentoActual || resMatch?.tipoDocumento || '';
    const docNum = h.documentoActual || resMatch?.dni || '';
    const docTexto = docNum ? `${(docTipo || 'DOC').toUpperCase()}: ${docNum}` : '—';
    const codResAct = h.codigoReservaActual || resMatch?.codigo || '—';

    const vals = [
      Number(h.piso || 1),
      sanitizeExcelCell(h.numero || h.id),
      sanitizeExcelCell(h.tipo || ''),
      sanitizeExcelCell(h.ala || 'Norte'),
      sanitizeExcelCell(h.vista || 'Vista Andina'),
      Number(h.areaM2 || 22),
      Number(h.capacidad || (h.tipo === 'Simple' ? 1 : 2)),
      Number(h.precioNoche || 0),
      estH,
      limpH,
      sanitizeExcelCell(huespedNom),
      sanitizeExcelCell(docTexto),
      sanitizeExcelCell(codResAct)
    ];

    vals.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, bold: i === 1, color: { argb: PALETTE.ink } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.alignment = { vertical: 'middle', horizontal: i === 4 || i === 10 || i === 11 ? 'left' : (i === 7 ? 'right' : 'center') };
    });

    row.getCell(1).numFmt = INT_FMT;
    row.getCell(8).numFmt = CURRENCY_FMT;
    applyBadgeStyle(row.getCell(9), estH === 'Libre' ? 'ok' : (estH === 'Ocupada' ? 'err' : (estH === 'Limpieza' ? 'warn' : 'neutral')));
    if (limpH === 'Limpia') applyBadgeStyle(row.getCell(10), 'ok');
    else if (limpH === 'Pendiente') applyBadgeStyle(row.getCell(10), 'warn');
    else if (limpH.startsWith('Bloqueada')) applyBadgeStyle(row.getCell(10), 'err');
  });

  if (habitaciones.length > 0) {
    wsHab.autoFilter = { from: 'A4', to: `M${habEnd}` };
    const totH = wsHab.getRow(habEnd + 1);
    totH.height = 25;
    totH.getCell(1).value = 'TOTAL';
    totH.getCell(2).value = { formula: `COUNTA(B${habStart}:B${habEnd})&" hab."` };
    totH.getCell(8).value = { formula: `AVERAGE(H${habStart}:H${habEnd})` };
    totH.getCell(8).numFmt = '"Prom. S/ "#,##0.00';
    for (let i = 1; i <= habCols.length; i++) {
      const c = totH.getCell(i);
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: PALETTE.forestDark } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.mintSoft } };
      c.border = borderThin(PALETTE.mintBorder);
      c.alignment = { vertical: 'middle', horizontal: i === 8 ? 'right' : 'center' };
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  // HOJA 5: BITÁCORA QR (Check-in / Check-out)
  // ════════════════════════════════════════════════════════════════════════
  const wsQr = wb.addWorksheet('Bitácora QR', {
    properties: { tabColor: { argb: PALETTE.blueText } },
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  wsQr.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  const qrCols = [
    { header: 'Fecha / Hora (Perú)', width: 19 },
    { header: 'Evento', width: 14 },
    { header: 'Código Reserva', width: 15 },
    { header: 'Huésped', width: 26 },
    { header: 'Documento', width: 14 },
    { header: 'Categoría', width: 14 },
    { header: 'Habitación', width: 12 },
    { header: 'Personas', width: 10 },
    { header: 'Operador', width: 15 },
    { header: 'Método Escaneo', width: 16 },
    { header: 'Observación', width: 26 }
  ];
  qrCols.forEach((c, i) => { wsQr.getColumn(i + 1).width = c.width; });
  styleBanner(wsQr, 'K', 'HOTEL TÁMPUR · BITÁCORA DE ESCANEOS QR (CHECK-IN / CHECK-OUT)', `Eventos registrados: ${historialQr.length}  |  Actualizado: ${fechaStr}`);

  const hdrQr = wsQr.getRow(4);
  qrCols.forEach((c, i) => { hdrQr.getCell(i + 1).value = c.header; });
  styleTableHeader(hdrQr, qrCols.length);

  historialQr.forEach((ev, idx) => {
    const row = wsQr.getRow(5 + idx);
    row.height = 22;
    const bg = idx % 2 === 1 ? PALETTE.surface : PALETTE.white;
    const esIn = ev.tipoEvento === 'CHECK_IN';

    const vals = [
      formatearFechaHora(ev.creadoEn),
      esIn ? 'CHECK-IN' : 'CHECK-OUT',
      sanitizeExcelCell(ev.codigoReserva),
      sanitizeExcelCell(ev.huespedNombre),
      sanitizeExcelCell(ev.huespedDni),
      sanitizeExcelCell(ev.tipoHabitacion || '—'),
      sanitizeExcelCell(ev.numeroHabitacion || '—'),
      Number(ev.huespedes || 1),
      sanitizeExcelCell(ev.operador || 'admin'),
      sanitizeExcelCell(ev.metodoEscaneo || 'QR'),
      sanitizeExcelCell(ev.observacion || '—')
    ];

    vals.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, bold: i === 2, color: { argb: PALETTE.ink } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.border = borderThin();
      cell.alignment = { vertical: 'middle', horizontal: i === 3 || i === 10 ? 'left' : 'center' };
    });
    applyBadgeStyle(row.getCell(2), esIn ? 'ok' : 'info');
  });

  if (historialQr.length > 0) {
    wsQr.autoFilter = { from: 'A4', to: `K${4 + historialQr.length}` };
  }

  return wb;
}

/** Recolecta los datos en vivo del servidor respetando permisos RBAC y descarga el archivo .xlsx. */
export async function exportarReporteExcelProfesional(btnEl = null) {
  const prevHtml = btnEl ? btnEl.innerHTML : null;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Generando Excel...';
  }

  try {
    const ExcelJS = await cargarExcelJs();
    const perfil = getAdminProfile() || { usuario: 'admin', rol: 'SUPERADMIN' };

    const safeFetchJson = async (url, fallback) => {
      try {
        const res = await fetchAdmin(url);
        if (!res.ok) return fallback;
        return await res.json();
      } catch (e) {
        if (e.message === '401') throw e;
        return fallback;
      }
    };

    const [reservas, pagos, ocupacion, historialQr] = await Promise.all([
      safeFetchJson(API_RESERVAS + '/api/reservas', []),
      safeFetchJson(API_RESERVAS + '/api/pagos', []),
      safeFetchJson(API_BACKOFFICE + '/api/ocupacion', habitacionesActuales),
      safeFetchJson(API_RESERVAS + '/api/checkin-out/historial', [])
    ]);

    const habitaciones = Array.isArray(ocupacion) && ocupacion.length ? ocupacion : habitacionesActuales;

    const wb = await construirLibroExcel(ExcelJS, {
      reservas: Array.isArray(reservas) ? reservas : [],
      pagos: Array.isArray(pagos) ? pagos : [],
      habitaciones,
      historialQr: Array.isArray(historialQr) ? historialQr : [],
      operador: perfil.usuario || 'admin',
      rol: perfil.rol || 'SUPERADMIN',
      incluirGraficos: true
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const fechaArchivo = new Date().toISOString().slice(0, 10);
    link.download = `HotelTampur-Reporte-Ejecutivo-${fechaArchivo}.xlsx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);

    showToast('Excel ejecutivo (.xlsx) con Dashboard y gráficos descargado.', 'ok', 4200);
  } catch (e) {
    if (e.message !== '401') {
      showToast('No se pudo generar el reporte Excel: ' + (e.message || 'error'), 'err', 4500);
    }
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = prevHtml;
    }
  }
}
