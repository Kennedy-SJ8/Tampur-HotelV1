package com.hoteltampur.pagos.strategy;

import org.springframework.stereotype.Component;

@Component
public class BilleteraDigitalPagoStrategy implements MetodoPagoStrategy {
    @Override
    public boolean soporta(String metodo) {
        return "yape".equalsIgnoreCase(metodo)
                || "plin".equalsIgnoreCase(metodo)
                || "transferencia".equalsIgnoreCase(metodo)
                || "interbancaria".equalsIgnoreCase(metodo);
    }

    @Override
    public String determinarEstado(String voucherUrl) {
        return "PENDIENTE_VOUCHER";
    }

    @Override
    public boolean requiereCorreoInmediato() {
        return true;
    }
}
