// Vercel Node.js Serverless Function — Monitor de salud Edge + Backend Render
const { applyApiHeaders } = require('./_lib/http');

module.exports = async function handler(req, res) {
  applyApiHeaders(res);
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const backendBase = (process.env.BACKEND_URL || 'https://tampur-monolito.onrender.com').replace(/\/+$/, '');
  const inicio = Date.now();
  let backend = { status: 'DOWN', latencyMs: null };

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const resp = await fetch(`${backendBase}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    backend = {
      status: resp.ok ? 'UP' : `HTTP_${resp.status}`,
      latencyMs: Date.now() - inicio
    };
  } catch (e) {
    backend = { status: 'UNREACHABLE', latencyMs: Date.now() - inicio };
  }

  return res.status(200).json({
    status: 'UP',
    runtime: 'node',
    nodeVersion: process.version,
    decolectaConfigured: Boolean((process.env.DECOLECTA_API_KEY || '').trim()),
    backend,
    timestamp: new Date().toISOString()
  });
};
