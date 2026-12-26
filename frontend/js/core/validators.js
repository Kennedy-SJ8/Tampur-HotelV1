// SRP: Validadores puros con mensajes de error exactos y claros para huéspedes peruanos y extranjeros.

import { parseFechaLocal } from './utils.js';

function esRepeticionFalsa(digitos) {
  return digitos.length >= 7 && /^(\d)\1+$/.test(digitos);
}

/**
 * Valida documento según el tipo elegido (DNI, RUC, PASAPORTE, CE).
 * Retorna { ok: boolean, error: string }.
 */
export function validarDocumento(valor, tipoDoc = 'DNI') {
  const v = String(valor || '').trim();
  const tipo = String(tipoDoc || 'DNI').toUpperCase();

  if (!v) {
    const vacios = {
      DNI: 'Ingrese su número de DNI peruano (8 dígitos).',
      RUC: 'Ingrese su número de RUC peruano (11 dígitos).',
      PASAPORTE: 'Ingrese su número de Pasaporte extranjero (6 a 15 caracteres).',
      CE: 'Ingrese su Carnet de Extranjería — CE (8 a 12 caracteres).'
    };
    return { ok: false, error: vacios[tipo] || 'Ingrese su documento de identidad.' };
  }

  if (tipo === 'DNI') {
    if (/\D/.test(v)) return { ok: false, error: 'El DNI peruano solo debe contener números (sin letras ni espacios).' };
    if (v.length < 8) return { ok: false, error: `DNI incompleto: faltan ${8 - v.length} dígito(s) (ingresó ${v.length} de 8).` };
    if (v.length > 8) return { ok: false, error: `DNI demasiado largo: ingresó ${v.length} dígitos y deben ser exactamente 8.` };
    if (esRepeticionFalsa(v)) return { ok: false, error: 'Ingrese un número de DNI real (no todos los dígitos iguales).' };
    return { ok: true, error: '' };
  }

  if (tipo === 'RUC') {
    if (/\D/.test(v)) return { ok: false, error: 'El RUC peruano solo debe contener números (sin letras ni espacios).' };
    if (v.length < 11) return { ok: false, error: `RUC incompleto: faltan ${11 - v.length} dígito(s) (ingresó ${v.length} de 11).` };
    if (v.length > 11) return { ok: false, error: `RUC demasiado largo: ingresó ${v.length} dígitos y deben ser exactamente 11.` };
    if (!/^(10|15|17|20)/.test(v)) return { ok: false, error: 'El RUC peruano debe empezar con 10 (persona), 20 (empresa), 15 o 17.' };
    return { ok: true, error: '' };
  }

  if (tipo === 'CE') {
    if (!/^[A-Za-z0-9]+$/.test(v)) return { ok: false, error: 'El Carnet de Extranjería (CE) solo admite letras y números (sin espacios ni símbolos).' };
    if (v.length < 8) return { ok: false, error: `Carnet de Extranjería incompleto: faltan ${8 - v.length} carácter(es) (mínimo 8).` };
    if (v.length > 12) return { ok: false, error: `Carnet de Extranjería demasiado largo: ingresó ${v.length} caracteres (máximo 12).` };
    if (esRepeticionFalsa(v)) return { ok: false, error: 'Ingrese un Carnet de Extranjería válido.' };
    return { ok: true, error: '' };
  }

  // PASAPORTE (Extranjero)
  if (!/^[A-Za-z0-9\-]+$/.test(v)) {
    return { ok: false, error: 'El Pasaporte solo admite letras, números o guion (sin espacios ni símbolos).' };
  }
  if (v.length < 6) {
    return { ok: false, error: `Pasaporte incompleto: faltan ${6 - v.length} carácter(es) (mínimo 6, ej. AB1234567).` };
  }
  if (v.length > 15) {
    return { ok: false, error: `Pasaporte demasiado largo: ingresó ${v.length} caracteres (máximo 15).` };
  }
  if (!/\d/.test(v)) {
    return { ok: false, error: 'El número de Pasaporte debe contener al menos un número (ej. AB1234567).' };
  }
  return { ok: true, error: '' };
}

/**
 * Valida teléfono con reglas exactas para Perú (9 dígitos empezando con 9 o +51 9XXXXXXXX)
 * y extranjeros (formato internacional E.164 +[código][número] o celular peruano si ya están en Perú).
 */
export function validarTelefono(valor, tipoDoc = 'DNI', obligatorio = false) {
  const raw = String(valor || '').trim();
  const tipo = String(tipoDoc || 'DNI').toUpperCase();
  const esExtranjero = tipo === 'PASAPORTE' || tipo === 'CE';

  if (!raw) {
    return obligatorio
      ? { ok: false, error: esExtranjero ? 'Ingrese su teléfono con código de país (ej. +56 9 1234 5678).' : 'Ingrese su número de celular peruano (ej. 943 370 504).' }
      : { ok: true, error: '' };
  }

  if (/[A-Za-z]/.test(raw) || !/^[+\d\s\-()]+$/.test(raw)) {
    return { ok: false, error: 'El teléfono solo puede contener números, espacios, guiones o "+" al inicio (sin letras ni símbolos).' };
  }

  const limpio = raw.replace(/[\s\-()]/g, '');
  if (limpio.indexOf('+') > 0 || (limpio.match(/\+/g) || []).length > 1) {
    return { ok: false, error: 'El símbolo "+" solo debe ir al inicio del código de país (ej. +51 943 370 504).' };
  }

  // Caso 1: Formato internacional explícito con '+'
  if (limpio.startsWith('+')) {
    const digitos = limpio.slice(1);
    if (!digitos) {
      return { ok: false, error: 'Escriba el código de país y número después del "+" (ej. +51 943 370 504 o +56 9 1234 5678).' };
    }
    if (digitos.startsWith('0')) {
      return { ok: false, error: 'El código de país después del "+" no puede empezar con 0 (ej. +51, +56, +57, +1, +34).' };
    }
    // Si indicó +51 (Perú), aplicar regla estricta de celular peruano
    if (digitos.startsWith('51')) {
      const localPe = digitos.slice(2);
      if (localPe.length < 9) {
        return { ok: false, error: `Con +51 (Perú) faltan ${9 - localPe.length} dígito(s). Un celular peruano tiene 9 dígitos empezando con 9 (ej. +51 943 370 504).` };
      }
      if (localPe.length > 9) {
        return { ok: false, error: `Con +51 (Perú) sobran ${localPe.length - 9} dígito(s). Un celular peruano tiene exactamente 9 dígitos (ej. +51 943 370 504).` };
      }
      if (!localPe.startsWith('9')) {
        return { ok: false, error: 'Con +51 (Perú), el número celular debe empezar con 9 (ej. +51 943 370 504).' };
      }
      if (esRepeticionFalsa(localPe)) {
        return { ok: false, error: 'Ingrese un número de celular peruano real (no todos los dígitos iguales).' };
      }
      return { ok: true, error: '' };
    }

    // Otros países (estándar internacional ITU-T E.164: 8 a 15 dígitos)
    if (digitos.length < 8) {
      return { ok: false, error: `Teléfono internacional incompleto (ingresó ${digitos.length} dígitos). Incluya código de país + número (mínimo 8 dígitos, ej. +56 9 1234 5678).` };
    }
    if (digitos.length > 15) {
      return { ok: false, error: `Teléfono internacional demasiado largo (${digitos.length} dígitos). El máximo estándar es 15 dígitos.` };
    }
    if (esRepeticionFalsa(digitos.slice(2))) {
      return { ok: false, error: 'Ingrese un número telefónico real.' };
    }
    return { ok: true, error: '' };
  }

  // Caso 2: Sin '+' inicial
  const digitos = limpio;
  // Permitir 51 + 9XXXXXXXX (11 dígitos) como Perú
  if (digitos.length === 11 && digitos.startsWith('51')) {
    const localPe = digitos.slice(2);
    if (!localPe.startsWith('9')) {
      return { ok: false, error: 'El celular peruano después de 51 debe empezar con 9 (ej. 943 370 504 o +51 943 370 504).' };
    }
    if (esRepeticionFalsa(localPe)) {
      return { ok: false, error: 'Ingrese un número de celular peruano real.' };
    }
    return { ok: true, error: '' };
  }

  // Si es extranjero sin '+'
  if (esExtranjero) {
    if (digitos.length === 9 && digitos.startsWith('9') && !esRepeticionFalsa(digitos)) {
      return { ok: true, error: '' }; // Extranjero con chip peruano
    }
    return {
      ok: false,
      error: 'Para número extranjero agregue "+" y código de país (ej. +1 555 123 4567, +56 9 1234 5678, +34 612 345 678), o un celular de Perú de 9 dígitos empezando con 9.'
    };
  }

  // Documento peruano (DNI / RUC): debe ser celular peruano de 9 dígitos empezando con 9
  if (digitos.length < 9) {
    return { ok: false, error: `Celular peruano incompleto: faltan ${9 - digitos.length} dígito(s). Debe tener 9 dígitos y empezar con 9 (ej. 943 370 504).` };
  }
  if (digitos.length > 9) {
    return { ok: false, error: `Ingresó ${digitos.length} dígitos. Un celular peruano tiene exactamente 9 dígitos (ej. 943 370 504). Si es extranjero, anteponga "+" y el código de país.` };
  }
  if (!digitos.startsWith('9')) {
    return { ok: false, error: 'El número de celular peruano debe empezar con 9 (ej. 943 370 504).' };
  }
  if (esRepeticionFalsa(digitos)) {
    return { ok: false, error: 'Ingrese un número de celular real (no todos los dígitos iguales).' };
  }
  return { ok: true, error: '' };
}

/** Valida nombre completo o razón social con feedback preciso. */
export function validarNombre(valor, tipoDoc = 'DNI') {
  const v = String(valor || '').trim();
  const tipo = String(tipoDoc || 'DNI').toUpperCase();
  if (!v) return { ok: false, error: tipo === 'RUC' ? 'Ingrese la razón social o nombre de la empresa.' : 'Ingrese su nombre y apellido completos.' };
  if (v.length < 3) return { ok: false, error: 'Nombre demasiado corto (mínimo 3 caracteres).' };
  if (/^\d+$/.test(v.replace(/\s+/g, ''))) return { ok: false, error: 'El nombre no puede contener solo números.' };
  if (!/^[a-záéíóúñü0-9\s.,&'\-]+$/i.test(v)) return { ok: false, error: 'El nombre contiene caracteres no permitidos.' };
  if (tipo !== 'RUC' && v.split(/\s+/).filter(Boolean).length < 2) {
    return { ok: false, error: 'Ingrese su nombre y apellido completos (ej. Juan Pérez).' };
  }
  return { ok: true, error: '' };
}

/** Valida correo electrónico diciendo exactamente qué falta. */
export function validarCorreo(valor) {
  const v = String(valor || '').trim();
  if (!v) return { ok: false, error: 'Ingrese su correo electrónico para recibir su Pase QR.' };
  if (/\s/.test(v)) return { ok: false, error: 'El correo electrónico no puede contener espacios.' };
  if (!v.includes('@')) return { ok: false, error: 'Falta el símbolo "@" en el correo (ej. nombre@gmail.com).' };
  const partes = v.split('@');
  if (partes.length !== 2 || !partes[0]) return { ok: false, error: 'Escriba el usuario antes del "@" (ej. nombre@gmail.com).' };
  if (!partes[1] || !partes[1].includes('.') || partes[1].startsWith('.') || partes[1].endsWith('.')) {
    return { ok: false, error: 'Falta un dominio válido después del "@" (ej. @gmail.com, @outlook.com).' };
  }
  const tld = partes[1].split('.').pop() || '';
  if (tld.length < 2) return { ok: false, error: 'La extensión del dominio del correo no es válida (ej. .com, .pe).' };
  return { ok: true, error: '' };
}

/** Valida rango de fechas de reserva (hoy <= llegada < salida, máx 90 noches). */
export function validarRangoFechas(entradaIso, salidaIso, hoyRef = new Date()) {
  const hoy = new Date(hoyRef);
  hoy.setHours(0, 0, 0, 0);
  const dEn = parseFechaLocal(entradaIso);
  const dSa = parseFechaLocal(salidaIso);

  let errEntrada = '';
  let errSalida = '';

  if (!dEn) errEntrada = 'Seleccione la fecha de llegada en el calendario.';
  else if (dEn < hoy) errEntrada = 'La fecha de llegada no puede ser anterior a hoy.';

  if (!dSa) errSalida = 'Seleccione la fecha de salida en el calendario.';
  else if (dEn && dSa <= dEn) errSalida = 'La salida debe ser al menos 1 día después de la llegada.';
  else if (dEn) {
    const noches = Math.round((dSa - dEn) / 86400000);
    if (noches > 90) errSalida = `La estadía máxima por reserva web es de 90 noches (seleccionó ${noches}).`;
  }

  return { ok: !errEntrada && !errSalida, errEntrada, errSalida };
}

/** Valida N° de operación opcional de Yape / Plin. */
export function validarNumeroOperacion(valor) {
  const v = String(valor || '').trim();
  if (!v) return { ok: true, error: '' };
  if (v.length < 4) return { ok: false, error: `N° de operación muy corto: ingrese al menos 4 caracteres (ingresó ${v.length}).` };
  if (!/^[A-Za-z0-9\-]{4,32}$/.test(v)) {
    return { ok: false, error: 'El N° de operación solo admite letras, números o guion (sin espacios).' };
  }
  return { ok: true, error: '' };
}
