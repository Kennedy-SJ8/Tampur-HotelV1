package com.hoteltampur.shared.port;

import java.util.Map;

/**
 * OCP + ISP + DIP: Contrato para proveedores de consulta de documentos de identidad.
 * Agregar nuevos tipos de documento (ej. CE) no modifica el servicio consumidor.
 */
public interface DocumentoLookupProvider {
    boolean soporta(String tipoDocumento, String numeroLimpio);
    String tipo();
    Map<String, Object> consultar(String numeroLimpio, String apiKey);
}
