package com.hoteltampur.shared.port;

/**
 * ISP + DIP: Puerto segregado para notificaciones de pagos.
 */
public interface NotificacionPagoPort {
    void enviarConfirmacionPago(String correo, String nombre, String codigoReserva,
                                String voucher, String metodo, Double monto, String estadoPago);
}
