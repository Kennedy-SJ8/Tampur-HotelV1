import test from 'node:test';
import assert from 'node:assert/strict';

// Entorno mínimo DOM/Storage para importar módulos ES del frontend en Node
globalThis.window = globalThis.window || {
  location: { origin: 'https://hotel-tampur.vercel.app', pathname: '/' },
  HOTEL_CONFIG: {}
};
globalThis.localStorage = globalThis.localStorage || {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};
globalThis.sessionStorage = globalThis.sessionStorage || {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};

const { sanitizeExcelCell, calcularMetricasReporte } = await import('../js/services/excelReportService.js');

test('Excel Report: protege celdas contra Formula Injection (=, +, -, @)', () => {
  assert.equal(sanitizeExcelCell('=CMD("calc")'), "'=CMD(\"calc\")");
  assert.equal(sanitizeExcelCell('+SUM(A1:A5)'), "'+SUM(A1:A5)");
  assert.equal(sanitizeExcelCell('-2+3'), "'-2+3");
  assert.equal(sanitizeExcelCell('@HYPERLINK("x")'), "'@HYPERLINK(\"x\")");
  assert.equal(sanitizeExcelCell('Juan\nPérez'), 'Juan Pérez');
  assert.equal(sanitizeExcelCell(null), '');
});

test('Excel Report: calcula KPIs, ADR, métodos de pago y ocupación por piso correctamente', () => {
  const reservas = [
    { codigo: 'TMP-001', tipoHabitacion: 'Simple', noches: 2, total: 120, metodoPago: 'yape', estado: 'Confirmada', estadoEstadia: 'CHECKED_IN' },
    { codigo: 'TMP-002', tipoHabitacion: 'King', noches: 3, total: 420, metodoPago: 'plin', estado: 'Confirmada', estadoEstadia: 'PENDIENTE' },
    { codigo: 'TMP-003', tipoHabitacion: 'Matrimonial', noches: 2, total: 160, metodoPago: 'yape', estado: 'Pendiente', estadoEstadia: 'PENDIENTE' },
    { codigo: 'TMP-004', tipoHabitacion: 'Queen', noches: 1, total: 120, metodoPago: 'efectivo', estado: 'Cancelada', estadoEstadia: 'CANCELADA' }
  ];
  const habitaciones = [
    { id: '101', piso: 1, estado: 'Ocupada' },
    { id: '102', piso: 1, estado: 'Libre' },
    { id: '201', piso: 2, estado: 'Ocupada' },
    { id: '301', piso: 3, estado: 'Libre' },
    { id: '401', piso: 4, estado: 'Ocupada' }
  ];

  const m = calcularMetricasReporte(reservas, habitaciones, [{ id: 'p1' }]);
  assert.equal(m.totalReservas, 4);
  assert.equal(m.ingresosConfirmados, 540);
  assert.equal(m.ingresosPendientes, 160);
  assert.equal(m.adr, 108); // 540 / 5 noches confirmadas
  assert.equal(m.tasaConfirmacion, 0.5); // 2/4
  assert.equal(m.alojadosQr, 1);

  const yape = m.porMetodo.find(x => x.key === 'yape');
  assert.equal(yape.cantidad, 2);
  assert.equal(yape.total, 280);
  assert.equal(yape.confirmado, 120);

  const piso1 = m.porPiso.find(p => p.piso === 1);
  assert.equal(piso1.ocupadas, 1);
  assert.equal(piso1.libres, 1);
  assert.equal(piso1.pct, 0.5);
});
