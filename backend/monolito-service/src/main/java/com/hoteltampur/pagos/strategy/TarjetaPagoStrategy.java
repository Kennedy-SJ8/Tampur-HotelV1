package com.hoteltampur.pagos.strategy;

import org.springframework.stereotype.Component;

@Component
public class TarjetaPagoStrategy implements MetodoPagoStrategy {
    @Override
    public boolean soporta(String metodo) {
        return "tarjeta".equalsIgnoreCase(metodo);
    }

    @Override
    public String determinarEstado(String voucherUrl) {
        return "APROBADO";
    }

    @Override
    public boolean requiereCorreoInmediato() {
        return true;
    }
}
