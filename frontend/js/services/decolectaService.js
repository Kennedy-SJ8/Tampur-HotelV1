// SRP: Consulta segura de DNI (RENIEC) y RUC (SUNAT) vía Decolecta (Vercel Edge + fallback Render).

import { API_DECOLECTA_VERCEL, API_DECOLECTA_BACKEND, fetchWithTimeout } from '../core/apiClient.js';

export async function consultarDecolectaApi(documento) {
  const limpio = (documento || '').replace(/\D/g, '');
  if (limpio.length !== 8 && limpio.length !== 11) {
    throw new Error('Ingrese un DNI de 8 dígitos o un RUC de 11 dígitos para buscar.');
  }

  const urls = [
    `${API_DECOLECTA_VERCEL}?documento=${encodeURIComponent(limpio)}`,
    `${API_DECOLECTA_BACKEND}?documento=${encodeURIComponent(limpio)}`
  ];

  let ultimoError = 'No se pudo consultar el documento.';
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 10000);
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) continue;
      const data = await res.json();
      if (res.ok && data && data.nombreCompleto) {
        return data;
      }
      if (res.status === 404 || res.status === 400 || res.status === 429) {
        throw new Error(data.error || 'Documento no encontrado.');
      }
      ultimoError = (data && data.error) || ultimoError;
    } catch (err) {
      if (err && (err.message.includes('no encontrado') || err.message.includes('dígito') || err.message.includes('Demasiadas'))) {
        throw err;
      }
      ultimoError = err && err.name === 'AbortError' ? 'Tiempo de espera agotado.' : ultimoError;
    }
  }
  throw new Error(ultimoError);
}
