const test = require('node:test');
const assert = require('node:assert/strict');
const decolectaHandler = require('../api/decolecta');
const healthHandler = require('../api/health');
const { createRateLimiter, createTtlCache } = require('../api/_lib/http');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; }
  };
}

test('HTTP helpers: rate limiter y TTL cache funcionan correctamente', () => {
  const rl = createRateLimiter({ windowMs: 10_000, max: 2 });
  assert.equal(rl.allow('10.0.0.1'), true);
  assert.equal(rl.allow('10.0.0.1'), true);
  assert.equal(rl.allow('10.0.0.1'), false);
  assert.equal(rl.allow('10.0.0.2'), true);

  const cache = createTtlCache({ ttlMs: 10_000, max: 2 });
  cache.set('a', { ok: 1 });
  cache.set('b', { ok: 2 });
  cache.set('c', { ok: 3 });
  assert.equal(cache.get('a'), null);
  assert.deepEqual(cache.get('c'), { ok: 3 });
});

test('Decolecta API: rechaza cuando falta DECOLECTA_API_KEY (503)', async () => {
  decolectaHandler._resetForTests();
  const prev = process.env.DECOLECTA_API_KEY;
  delete process.env.DECOLECTA_API_KEY;
  const res = createMockRes();
  await decolectaHandler({ method: 'GET', query: { documento: '46027897' }, headers: {}, socket: { remoteAddress: '1.1.1.1' } }, res);
  assert.equal(res.statusCode, 503);
  if (prev !== undefined) process.env.DECOLECTA_API_KEY = prev;
});

test('Decolecta API: valida formato de documento (400)', async () => {
  decolectaHandler._resetForTests();
  process.env.DECOLECTA_API_KEY = 'dummy_key';
  const res = createMockRes();
  await decolectaHandler({ method: 'GET', query: { documento: '12345' }, headers: {}, socket: { remoteAddress: '1.1.1.2' } }, res);
  assert.equal(res.statusCode, 400);
});

test('Decolecta API: normaliza DNI RENIEC y usa caché en segunda consulta', async () => {
  decolectaHandler._resetForTests();
  process.env.DECOLECTA_API_KEY = 'dummy_key';
  let calls = 0;
  const origFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls++;
    assert.match(url, /\/v1\/reniec\/dni\?numero=46027897$/);
    assert.equal(opts.headers.Authorization, 'Bearer dummy_key');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        first_name: 'ROXANA KARINA',
        first_last_name: 'DELGADO',
        second_last_name: 'HUAMANI',
        document_number: '46027897'
      })
    };
  };

  try {
    const res1 = createMockRes();
    await decolectaHandler({ method: 'GET', query: { documento: '46027897' }, headers: {}, socket: { remoteAddress: '1.1.1.3' } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.body.nombreCompleto, 'ROXANA KARINA DELGADO HUAMANI');
    assert.equal(res1.body.verificado, true);
    assert.equal(res1.body.tipoDocumento, 'DNI');

    const res2 = createMockRes();
    await decolectaHandler({ method: 'GET', query: { documento: '46027897' }, headers: {}, socket: { remoteAddress: '1.1.1.3' } }, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.body.cached, true);
    assert.equal(calls, 1);
  } finally {
    global.fetch = origFetch;
  }
});

test('Decolecta API: normaliza RUC SUNAT correctamente', async () => {
  decolectaHandler._resetForTests();
  process.env.DECOLECTA_API_KEY = 'dummy_key';
  const origFetch = global.fetch;
  global.fetch = async url => {
    assert.match(url, /\/v1\/sunat\/ruc\?numero=20601030013$/);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        razon_social: 'REXTIE S.A.C.',
        numero_documento: '20601030013',
        estado: 'ACTIVO',
        condicion: 'HABIDO'
      })
    };
  };

  try {
    const res = createMockRes();
    await decolectaHandler({ method: 'GET', query: { documento: '20601030013' }, headers: {}, socket: { remoteAddress: '1.1.1.4' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.tipoDocumento, 'RUC');
    assert.equal(res.body.nombreCompleto, 'REXTIE S.A.C.');
    assert.equal(res.body.estado, 'ACTIVO');
  } finally {
    global.fetch = origFetch;
  }
});

test('Health API: retorna estado UP y latencia del backend', async () => {
  const origFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200 });
  try {
    const res = createMockRes();
    await healthHandler({ method: 'GET', headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'UP');
    assert.equal(res.body.backend.status, 'UP');
  } finally {
    global.fetch = origFetch;
  }
});
