package com.hoteltampur.shared.port;

import com.hoteltampur.reservas.model.ReservaEntity;

import java.util.List;

/**
 * DIP: Puerto para notificaciones de vencimiento próximo de Check-out.
 */
public interface NotificacionCheckoutPort {
    boolean enviarAlertaCheckoutProximo(ReservaEntity reserva,
                                        List<String> destinatariosRecepcion,
                                        boolean enviarTambienAlHuesped);
}
