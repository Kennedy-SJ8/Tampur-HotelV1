package com.hoteltampur.shared.port;

import com.hoteltampur.reservas.model.Reserva;

/**
 * ISP + DIP: Puerto segregado para notificaciones de reservas.
 */
public interface NotificacionReservaPort {
    void enviarConfirmacionReserva(Reserva reserva);
}
