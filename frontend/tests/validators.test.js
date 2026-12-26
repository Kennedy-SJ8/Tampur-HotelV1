import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validarDocumento,
  validarTelefono,
  validarNombre,
  validarCorreo,
  validarRangoFechas,
  validarNumeroOperacion
} from '../js/core/validators.js';

test('Teléfono Perú (DNI/RUC): exige 9 dígitos empezando con 9 o +51 9XXXXXXXX con error exacto', () => {
  assert.equal(validarTelefono('943 370 504', 'DNI').ok, true);
  assert.equal(validarTelefono('+51 943-370-504', 'DNI').ok, true);
  assert.equal(validarTelefono('', 'DNI', false).ok, true);

  const sinNueve = validarTelefono('843370504', 'DNI');
  assert.equal(sinNueve.ok, false);
  assert.match(sinNueve.error, /empezar con 9/i);

  const corto = validarTelefono('9433705', 'DNI');
  assert.equal(corto.ok, false);
  assert.match(corto.error, /faltan 2 dígito/i);

  const largo = validarTelefono('94337050499', 'DNI');
  assert.equal(largo.ok, false);
  assert.match(largo.error, /11 dígitos/i);

  const falso = validarTelefono('999999999', 'DNI');
  assert.equal(falso.ok, false);
  assert.match(falso.error, /real/i);

  const letras = validarTelefono('943abc504', 'DNI');
  assert.equal(letras.ok, false);
  assert.match(letras.error, /sin letras/i);
});

test('Teléfono Extranjero (Pasaporte/CE): acepta +código E.164 o celular peruano 9XXXXXXXX y explica errores exactos', () => {
  assert.equal(validarTelefono('+56 9 1234 5678', 'PASAPORTE').ok, true);
  assert.equal(validarTelefono('+1 (555) 123-4567', 'PASAPORTE').ok, true);
  assert.equal(validarTelefono('+34 612 345 678', 'PASAPORTE').ok, true);
  assert.equal(validarTelefono('943370504', 'PASAPORTE').ok, true); // Extranjero con chip peruano
  assert.equal(validarTelefono('943370504', 'CE').ok, true);

  const sinMas = validarTelefono('56912345678', 'PASAPORTE');
  assert.equal(sinMas.ok, false);
  assert.match(sinMas.error, /agregue "\+"/i);

  const masCero = validarTelefono('+05691234567', 'PASAPORTE');
  assert.equal(masCero.ok, false);
  assert.match(masCero.error, /no puede empezar con 0/i);

  const mas51Malo = validarTelefono('+51 812345678', 'PASAPORTE');
  assert.equal(mas51Malo.ok, false);
  assert.match(mas51Malo.error, /empezar con 9/i);

  const intlCorto = validarTelefono('+1 555', 'PASAPORTE');
  assert.equal(intlCorto.ok, false);
  assert.match(intlCorto.error, /incompleto/i);
});

test('Documento: valida exactamente DNI, RUC, Pasaporte y CE con mensajes específicos', () => {
  assert.equal(validarDocumento('46027897', 'DNI').ok, true);
  assert.match(validarDocumento('460278', 'DNI').error, /faltan 2 dígito/i);
  assert.match(validarDocumento('4602789A', 'DNI').error, /solo debe contener números/i);

  assert.equal(validarDocumento('20123456789', 'RUC').ok, true);
  assert.match(validarDocumento('30123456789', 'RUC').error, /empezar con 10/i);

  assert.equal(validarDocumento('AB1234567', 'PASAPORTE').ok, true);
  assert.match(validarDocumento('ABCDEF', 'PASAPORTE').error, /al menos un número/i);
  assert.match(validarDocumento('AB12', 'PASAPORTE').error, /faltan 2 carácter/i);

  assert.equal(validarDocumento('001234567', 'CE').ok, true);
  assert.match(validarDocumento('00123', 'CE').error, /faltan 3 carácter/i);
});

test('Nombre, Correo, Fechas y N° Operación entregan el motivo exacto del error', () => {
  assert.match(validarNombre('Juan', 'DNI').error, /nombre y apellido/i);
  assert.equal(validarNombre('Juan Pérez', 'DNI').ok, true);
  assert.equal(validarNombre('TAMPUR SAC', 'RUC').ok, true);

  assert.match(validarCorreo('juan.gmail.com').error, /Falta el símbolo "@"/i);
  assert.match(validarCorreo('juan@gmail').error, /dominio válido/i);
  assert.equal(validarCorreo('juan@gmail.com').ok, true);

  const fBad = validarRangoFechas('2026-12-28', '2026-12-28', new Date(2026, 11, 26));
  assert.equal(fBad.ok, false);
  assert.match(fBad.errSalida, /al menos 1 día después/i);

  assert.equal(validarNumeroOperacion('12345678').ok, true);
  assert.match(validarNumeroOperacion('12').error, /al menos 4 caracteres/i);
});
