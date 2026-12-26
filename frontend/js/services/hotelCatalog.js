// SRP: Catálogo de 4 pisos / 20 habitaciones reales (Simple, Matrimonial, Queen, King),
// gestión de tarifas y conversión multimoneda.

import { API_RESERVAS, fetchWithTimeout } from '../core/apiClient.js';

export const PISOS_META = {
  1: { nombre: 'Piso 1 · Ala Valle & Jardín', subtitulo: 'Acceso directo · Simple y Matrimonial', altura: 'Nivel 1 · Recepción' },
  2: { nombre: 'Piso 2 · Ala Cordillera', subtitulo: 'Vistas a la sierra · Matrimonial y Queen', altura: 'Nivel 2 · Balcones' },
  3: { nombre: 'Piso 3 · Ala Mirador Andino', subtitulo: 'Altura panorámica · Queen y King', altura: 'Nivel 3 · Mirador' },
  4: { nombre: 'Piso 4 · Penthouse Cumbres', subtitulo: 'Suites superiores · King Panorámico', altura: 'Nivel 4 · Terraza 3,200m' }
};

export const HABITACIONES_SIMULADAS = [
  // Piso 1
  { id: '101', numero: 101, piso: 1, ala: 'Norte', tipo: 'Simple', precioNoche: 60, areaM2: 18, capacidad: 1, vista: 'Vista al Jardín', estado: 'Libre', limpieza: '', descripcion: 'Cama individual, baño privado con agua caliente 24h y Wi-Fi fibra' },
  { id: '102', numero: 102, piso: 1, ala: 'Norte', tipo: 'Simple', precioNoche: 60, areaM2: 18, capacidad: 1, vista: 'Vista al Patio Andino', estado: 'Libre', limpieza: '', descripcion: 'Cama individual, escritorio de trabajo y ropa de cama térmica' },
  { id: '103', numero: 103, piso: 1, ala: 'Norte', tipo: 'Simple', precioNoche: 60, areaM2: 18, capacidad: 1, vista: 'Vista Calle Magnolias', estado: 'Libre', limpieza: '', descripcion: 'Cama individual silenciosa, ideal para viajeros de paso' },
  { id: '104', numero: 104, piso: 1, ala: 'Sur', tipo: 'Simple', precioNoche: 60, areaM2: 19, capacidad: 1, vista: 'Acceso Directo Jardín', estado: 'Libre', limpieza: '', descripcion: 'Habitación accesible en primer nivel con baño amplio' },
  { id: '105', numero: 105, piso: 1, ala: 'Sur', tipo: 'Matrimonial', precioNoche: 80, areaM2: 22, capacidad: 2, vista: 'Vista al Jardín', estado: 'Libre', limpieza: '', descripcion: 'Cama matrimonial, TV por cable y calefacción de altura' },
  { id: '106', numero: 106, piso: 1, ala: 'Sur', tipo: 'Matrimonial', precioNoche: 80, areaM2: 22, capacidad: 2, vista: 'Vista al Valle', estado: 'Libre', limpieza: '', descripcion: 'Cama matrimonial con ventanal luminoso hacia el valle' },
  // Piso 2
  { id: '201', numero: 201, piso: 2, ala: 'Norte', tipo: 'Matrimonial', precioNoche: 80, areaM2: 23, capacidad: 2, vista: 'Vista a la Montaña', estado: 'Libre', limpieza: '', descripcion: 'Cama matrimonial con aislamiento térmico y vista andina' },
  { id: '202', numero: 202, piso: 2, ala: 'Norte', tipo: 'Matrimonial', precioNoche: 80, areaM2: 23, capacidad: 2, vista: 'Vista a la Montaña', estado: 'Libre', limpieza: '', descripcion: 'Cama matrimonial acogedora con agua caliente permanente' },
  { id: '203', numero: 203, piso: 2, ala: 'Norte', tipo: 'Matrimonial', precioNoche: 80, areaM2: 24, capacidad: 2, vista: 'Balcón Francés', estado: 'Libre', limpieza: '', descripcion: 'Cama matrimonial con balcón francés hacia los cerros' },
  { id: '204', numero: 204, piso: 2, ala: 'Sur', tipo: 'Queen', precioNoche: 120, areaM2: 28, capacidad: 2, vista: 'Balcón con Vista', estado: 'Libre', limpieza: '', descripcion: 'Cama Queen Size, balcón privado y zona de estar' },
  { id: '205', numero: 205, piso: 2, ala: 'Sur', tipo: 'Queen', precioNoche: 120, areaM2: 28, capacidad: 2, vista: 'Balcón con Vista', estado: 'Libre', limpieza: '', descripcion: 'Cama Queen Size, Smart TV y vista despejada a la sierra' },
  { id: '206', numero: 206, piso: 2, ala: 'Sur', tipo: 'Queen', precioNoche: 120, areaM2: 29, capacidad: 2, vista: 'Vista al Río Rímac', estado: 'Libre', limpieza: '', descripcion: 'Cama Queen Size esquinera con sonido natural del valle' },
  // Piso 3
  { id: '301', numero: 301, piso: 3, ala: 'Norte', tipo: 'Queen', precioNoche: 120, areaM2: 30, capacidad: 2, vista: 'Balcón Panorámico', estado: 'Libre', limpieza: '', descripcion: 'Cama Queen Size en altura con balcón panorámico' },
  { id: '302', numero: 302, piso: 3, ala: 'Norte', tipo: 'Queen', precioNoche: 120, areaM2: 30, capacidad: 2, vista: 'Balcón Panorámico', estado: 'Libre', limpieza: '', descripcion: 'Cama Queen Size luminosa con escritorio y TV cable' },
  { id: '303', numero: 303, piso: 3, ala: 'Sur', tipo: 'King', precioNoche: 140, areaM2: 36, capacidad: 2, vista: 'Mirador Cordillera', estado: 'Libre', limpieza: '', descripcion: 'Cama King Size, ducha de lluvia y Smart TV 50"' },
  { id: '304', numero: 304, piso: 3, ala: 'Sur', tipo: 'King', precioNoche: 140, areaM2: 36, capacidad: 2, vista: 'Mirador Cordillera', estado: 'Libre', limpieza: '', descripcion: 'Cama King Size con balcón privado y minibar' },
  // Piso 4
  { id: '401', numero: 401, piso: 4, ala: 'Norte', tipo: 'King', precioNoche: 140, areaM2: 38, capacidad: 2, vista: 'Vista 180° Cordillera', estado: 'Libre', limpieza: '', descripcion: 'Suite King en piso superior con vista abierta a los Andes' },
  { id: '402', numero: 402, piso: 4, ala: 'Norte', tipo: 'King', precioNoche: 140, areaM2: 38, capacidad: 2, vista: 'Vista 180° Cordillera', estado: 'Libre', limpieza: '', descripcion: 'Suite King con ducha de lluvia, Smart TV y ambiente silencioso' },
  { id: '403', numero: 403, piso: 4, ala: 'Sur', tipo: 'King', precioNoche: 140, areaM2: 40, capacidad: 2, vista: 'Terraza Privada', estado: 'Libre', limpieza: '', descripcion: 'Suite King con terraza privada ideal para amaneceres andinos' },
  { id: '404', numero: 404, piso: 4, ala: 'Sur', tipo: 'King', precioNoche: 140, areaM2: 42, capacidad: 2, vista: 'Suite Esquinera 360°', estado: 'Libre', limpieza: '', descripcion: 'Suite principal esquinera con doble balcón panorámico' }
];

export const MONEDAS = [
  { code: 'PEN', simbolo: 'S/', nombre: 'Soles peruanos' },
  { code: 'USD', simbolo: 'US$', nombre: 'Dólar estadounidense' },
  { code: 'EUR', simbolo: '€', nombre: 'Euro' },
  { code: 'GBP', simbolo: '£', nombre: 'Libra esterlina' },
  { code: 'BRL', simbolo: 'R$', nombre: 'Real brasileño' },
  { code: 'MXN', simbolo: 'MX$', nombre: 'Peso mexicano' },
  { code: 'ARS', simbolo: 'AR$', nombre: 'Peso argentino' },
  { code: 'CLP', simbolo: 'CL$', nombre: 'Peso chileno' }
];

const TASAS_FALLBACK = { PEN: 1, USD: 0.27, EUR: 0.25, GBP: 0.21, BRL: 1.35, MXN: 4.7, ARS: 270, CLP: 260 };

export const TARIFAS = { simple: 60, matrimonial: 80, queen: 120, king: 140 };
export let monedaActual = 'PEN';
export let tasasMoneda = { ...TASAS_FALLBACK };
export let habitacionesActuales = HABITACIONES_SIMULADAS.map(h => ({ ...h }));

const listeners = new Set();
export function suscribirCatalogo(fn) { listeners.add(fn); }
function notificar() { listeners.forEach(fn => { try { fn(); } catch (e) {} }); }

const CATALOGO_CACHE_KEY = 'tampur_catalogo_cache_v1';
const CATALOGO_TTL_MS = 5 * 60 * 1000; // 5 minutos (Stale-While-Revalidate)

function puedeUsarCacheRendimiento() {
  try {
    const raw = localStorage.getItem('tampur_cookie_consent_v2');
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    return parsed.rendimiento !== false;
  } catch (e) {
    return true;
  }
}

export function cargarTarifasLocales() {
  try {
    const raw = localStorage.getItem('tampur_tarifas');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.simple != null) TARIFAS.simple = parsed.simple;
      if (parsed.matrimonial != null) TARIFAS.matrimonial = parsed.matrimonial;
      if (parsed.queen != null) TARIFAS.queen = parsed.queen;
      if (parsed.king != null) TARIFAS.king = parsed.king;
    }
    if (puedeUsarCacheRendimiento()) {
      const cachedCatalog = JSON.parse(localStorage.getItem(CATALOGO_CACHE_KEY) || 'null');
      if (cachedCatalog && Array.isArray(cachedCatalog.rooms) && cachedCatalog.rooms.length >= 16) {
        habitacionesActuales = cachedCatalog.rooms;
      }
    }
  } catch (e) {}
  sincronizarPreciosEnHabitaciones();
}

function sincronizarPreciosEnHabitaciones() {
  habitacionesActuales.forEach(h => {
    const k = (h.tipo || '').toLowerCase();
    if (TARIFAS[k] != null) h.precioNoche = TARIFAS[k];
  });
}

export async function sincronizarHabitacionesDesdeServidor(forzar = false) {
  try {
    if (!forzar && puedeUsarCacheRendimiento()) {
      const cached = JSON.parse(localStorage.getItem(CATALOGO_CACHE_KEY) || 'null');
      if (cached && Array.isArray(cached.rooms) && Date.now() - Number(cached.t || 0) < CATALOGO_TTL_MS) {
        habitacionesActuales = cached.rooms;
        sincronizarPreciosEnHabitaciones();
        notificar();
        return habitacionesActuales;
      }
    }
    const res = await fetchWithTimeout(API_RESERVAS + '/api/habitaciones', {}, 12000);
    if (!res.ok) return habitacionesActuales;
    const rooms = await res.json();
    if (Array.isArray(rooms) && rooms.length) {
      const simMap = new Map(HABITACIONES_SIMULADAS.map(h => [h.id, h]));
      rooms.forEach(r => {
        const tipo = (r.tipo || '').toLowerCase();
        if (r.precioNoche > 0 && TARIFAS[tipo] !== undefined) {
          TARIFAS[tipo] = r.precioNoche;
        }
      });
      localStorage.setItem('tampur_tarifas', JSON.stringify(TARIFAS));

      // Si el backend ya está actualizado con 20 habitaciones (101..404), usarlas directamente;
      // si todavía tuviera un catálogo legacy, fusionar con nuestra simulación de 4 pisos.
      if (rooms.length >= 16) {
        habitacionesActuales = rooms.map(r => {
          const base = simMap.get(String(r.id)) || {};
          return {
            ...base,
            ...r,
            numero: r.numero || base.numero || parseInt(r.id, 10) || 101,
            piso: r.piso || base.piso || Math.max(1, Math.floor((parseInt(r.id, 10) || 101) / 100)),
            ala: r.ala || base.ala || 'Norte',
            vista: r.vista || base.vista || 'Vista a la Montaña',
            areaM2: r.areaM2 || base.areaM2 || 24,
            capacidad: r.capacidad || base.capacidad || (r.tipo === 'Simple' ? 1 : 2),
            descripcion: r.descripcion || base.descripcion || ''
          };
        }).sort((a, b) => a.piso - b.piso || a.numero - b.numero);
        if (puedeUsarCacheRendimiento()) {
          localStorage.setItem(CATALOGO_CACHE_KEY, JSON.stringify({ rooms: habitacionesActuales, t: Date.now() }));
        }
      } else {
        sincronizarPreciosEnHabitaciones();
      }
      notificar();
    }
  } catch (e) {}
  return habitacionesActuales;
}

export async function cargarTasasCambio() {
  try {
    const cache = JSON.parse(localStorage.getItem('tampur_tasas') || 'null');
    if (cache && cache.rates && Date.now() - cache.t < 6 * 3600 * 1000) {
      tasasMoneda = cache.rates;
    } else {
      const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/PEN', {}, 8000);
      if (res.ok) {
        const data = await res.json();
        if (data && data.result === 'success' && data.rates) {
          tasasMoneda = { ...TASAS_FALLBACK, ...data.rates };
          localStorage.setItem('tampur_tasas', JSON.stringify({ rates: tasasMoneda, t: Date.now() }));
        }
      }
    }
  } catch (e) {
    tasasMoneda = { ...TASAS_FALLBACK };
  }
  notificar();
}

export function setMonedaActual(code) {
  monedaActual = code || 'PEN';
  localStorage.setItem('tampur_moneda', monedaActual);
  notificar();
}

export function formatearPrecio(pen) {
  const valor = Number(pen || 0) * (tasasMoneda[monedaActual] || 1);
  let maxDec = 0;
  if (valor < 1) maxDec = 2;
  else if (valor < 100) maxDec = 1;
  const numero = valor.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: maxDec });
  const m = MONEDAS.find(x => x.code === monedaActual);
  return (m ? m.simbolo + ' ' : '') + numero;
}

export function getPistaMoneda() {
  if (monedaActual === 'PEN') return '';
  const m = MONEDAS.find(x => x.code === monedaActual);
  const tasa = tasasMoneda[monedaActual] || 1;
  const porUnidad = (1 / tasa).toFixed(tasa > 100 ? 4 : 2);
  return '1 ' + (m ? m.code : '') + ' ≈ S/ ' + porUnidad;
}

export function getHabitacionesLocalAdmin() {
  try {
    const saved = JSON.parse(localStorage.getItem('tampur_habitaciones_v2') || 'null');
    if (Array.isArray(saved) && saved.length >= 16) return saved;
  } catch (e) {}
  return habitacionesActuales.map(h => ({ ...h }));
}

export function setHabitacionesLocalAdmin(lista) {
  localStorage.setItem('tampur_habitaciones_v2', JSON.stringify(lista));
}
