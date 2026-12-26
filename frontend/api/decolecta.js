// Vercel Node.js Serverless Function — Proxy seguro para Decolecta (RENIEC DNI & SUNAT RUC)
// Variable de entorno requerida en Vercel: DECOLECTA_API_KEY

const { getClientIp, createRateLimiter, createTtlCache, applyApiHeaders } = require('./_lib/http');

const cache = createTtlCache({ ttlMs: 24 * 60 * 60 * 1000, max: 500 });
const rateLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 25 });

function normalizarDni(numero, raw) {
  const nombres = (raw.first_name || raw.nombres || '').trim();
  const apellidoPaterno = (raw.first_last_name || raw.apellidoPaterno || raw.apellido_paterno || '').trim();
  const apellidoMaterno = (raw.second_last_name || raw.apellidoMaterno || raw.apellido_materno || '').trim();
  const armado = [nombres, apellidoPaterno, apellidoMaterno].filter(Boolean).join(' ').trim();
  const nombreCompleto = armado || (raw.full_name || raw.nombre || raw.nombreCompleto || '').trim();

  return {
    verificado: true,
    fuente: 'RENIEC (Decolecta)',
    tipoDocumento: 'DNI',
    numero: (raw.document_number || raw.numeroDocumento || numero).toString().trim(),
    nombres,
    apellidoPaterno,
    apellidoMaterno,
    nombreCompleto
  };
}

function normalizarRuc(numero, raw) {
  const razonSocial = (raw.razon_social || raw.razonSocial || raw.nombre || '').trim();
  return {
    verificado: true,
    fuente: 'SUNAT (Decolecta)',
    tipoDocumento: 'RUC',
    numero: (raw.numero_documento || raw.numeroDocumento || numero).toString().trim(),
    razonSocial,
    nombreCompleto: razonSocial,
    estado: (raw.estado || '').trim(),
    condicion: (raw.condicion || '').trim(),
    direccion: (raw.direccion || '').trim(),
    ubigeo: (raw.ubigeo || '').toString().trim()
  };
}

async function handler(req, res) {
  applyApiHeaders(res);

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido. Use GET.' });
  }

  if (!rateLimiter.allow(getClientIp(req))) {
    return res.status(429).json({ error: 'Demasiadas consultas. Intente nuevamente en un minuto.' });
  }

  const apiKey = (process.env.DECOLECTA_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      error: 'Servicio de consulta DNI/RUC no configurado en el servidor (falta DECOLECTA_API_KEY).'
    });
  }

  const rawDoc = (req.query?.documento || req.query?.numero || '').toString().replace(/\D/g, '');
  let tipo = (req.query?.tipo || '').toString().toUpperCase();
  if (!tipo) {
    if (rawDoc.length === 8) tipo = 'DNI';
    else if (rawDoc.length === 11) tipo = 'RUC';
  }

  if (tipo === 'DNI' && !/^\d{8}$/.test(rawDoc)) {
    return res.status(400).json({ error: 'El DNI debe tener exactamente 8 dígitos numéricos.' });
  }
  if (tipo === 'RUC' && !/^\d{11}$/.test(rawDoc)) {
    return res.status(400).json({ error: 'El RUC debe tener exactamente 11 dígitos numéricos.' });
  }
  if (tipo !== 'DNI' && tipo !== 'RUC') {
    return res.status(400).json({ error: 'Ingrese un DNI de 8 dígitos o un RUC de 11 dígitos.' });
  }

  const cacheKey = `${tipo}:${rawDoc}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return res.status(200).json({ ...cached, cached: true });
  }

  const endpoint =
    tipo === 'DNI'
      ? `https://api.decolecta.com/v1/reniec/dni?numero=${encodeURIComponent(rawDoc)}`
      : `https://api.decolecta.com/v1/sunat/ruc?numero=${encodeURIComponent(rawDoc)}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const upstream = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (upstream.status === 404 || upstream.status === 422) {
      return res.status(404).json({ error: `No se encontraron datos para el ${tipo} ${rawDoc}.` });
    }
    if (upstream.status === 401 || upstream.status === 403) {
      return res.status(502).json({ error: 'Token de Decolecta inválido o sin permisos.' });
    }
    if (upstream.status === 429) {
      return res.status(429).json({ error: 'Límite de consultas Decolecta alcanzado temporalmente.' });
    }
    if (!upstream.ok) {
      return res.status(502).json({ error: 'Error consultando el servicio Decolecta.' });
    }

    const raw = await upstream.json();
    const normalizado = tipo === 'DNI' ? normalizarDni(rawDoc, raw) : normalizarRuc(rawDoc, raw);
    if (!normalizado.nombreCompleto) {
      return res.status(404).json({ error: `No se encontraron datos válidos para el ${tipo} ${rawDoc}.` });
    }

    cache.set(cacheKey, normalizado);
    return res.status(200).json(normalizado);
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    return res.status(isAbort ? 504 : 502).json({
      error: isAbort
        ? 'Tiempo de espera agotado al consultar Decolecta.'
        : 'No se pudo conectar con el servicio de verificación.'
    });
  }
}

handler._resetForTests = () => {
  cache.clear();
  rateLimiter.reset();
};

module.exports = handler;
