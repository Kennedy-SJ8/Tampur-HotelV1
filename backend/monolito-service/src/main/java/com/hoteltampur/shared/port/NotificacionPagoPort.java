package com.hoteltampur.shared.port;

/**
 * ISP + DIP: Puerto segregado para notificaciones de pagos (cliente + alerta a recepción).
 */
public interface NotificacionPagoPort {
    void enviarConfirmacionPago(String correo, String nombre, String codigoReserva,
                                String voucher, String metodo, Double monto, String estadoPago);

    void enviarAlertaRecepcionPagoReportado(String codigoReserva, String nombreHuesped, String dni,
                                            String telefono, String correoHuesped, String tipoHabitacion,
                                            String numeroHabitacion, String metodo, Double monto,
                                            String voucher, String numeroOperacion, boolean tieneCaptura);
}
