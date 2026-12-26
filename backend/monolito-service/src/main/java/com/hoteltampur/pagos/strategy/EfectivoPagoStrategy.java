package com.hoteltampur.pagos.strategy;

import org.springframework.stereotype.Component;

@Component
public class EfectivoPagoStrategy implements MetodoPagoStrategy {
    @Override
    public boolean soporta(String metodo) {
        return metodo == null || metodo.isBlank() || "efectivo".equalsIgnoreCase(metodo);
    }

    @Override
    public String determinarEstado(String voucherUrl) {
        return "PAGO_EN_RECEPCION";
    }

    @Override
    public boolean requiereCorreoInmediato() {
        return false;
    }
}
