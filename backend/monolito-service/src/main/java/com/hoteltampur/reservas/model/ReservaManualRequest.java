package com.hoteltampur.reservas.model;

import java.time.LocalDate;

/**
 * Solicitud exclusiva de Recepción / Superadmin para registrar reservas manuales
 * (huéspedes presenciales / walk-in o telefónicos) con pago y Check-in inmediato opcional.
 */
public record ReservaManualRequest(
        String tipoHabitacion,
        String nombre,
        String dni,
        String tipoDocumento,
        Boolean documentoVerificado,
        String correo,
        String telefono,
        LocalDate fechaEntrada,
        LocalDate fechaSalida,
        String metodoPago,
        Integer huespedes,
        String numeroHabitacionPreferida,
        Boolean pagoConfirmado,
        Boolean checkinInmediato,
        String numeroOperacion
) {
}
