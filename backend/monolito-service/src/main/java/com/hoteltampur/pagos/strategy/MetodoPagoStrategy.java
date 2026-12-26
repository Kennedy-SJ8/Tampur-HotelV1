package com.hoteltampur.pagos.strategy;

/**
 * OCP + LSP + Strategy Pattern: Cada método de pago define su propia regla de procesamiento.
 */
public interface MetodoPagoStrategy {
    boolean soporta(String metodo);
    String determinarEstado(String voucherUrl);
    boolean requiereCorreoInmediato();
}
