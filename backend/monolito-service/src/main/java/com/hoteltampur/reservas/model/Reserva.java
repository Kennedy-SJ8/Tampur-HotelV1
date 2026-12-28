package com.hoteltampur.reservas.model;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record Reserva(
        String codigo,
        String tipoHabitacion,
        String nombre,
        String dni,
        String tipoDocumento,
        boolean documentoVerificado,
        String correo,
        String telefono,
        LocalDate fechaEntrada,
        LocalDate fechaSalida,
        int noches,
        double total,
        String estado,
        String numeroHabitacion,
        String metodoPago,
        int huespedes,
        boolean checkinHoy,
        boolean checkoutHoy,
        String qrToken,
        String estadoEstadia,
        LocalDateTime checkinRealEn,
        LocalDateTime checkoutRealEn,
        String checkinPor,
        String checkoutPor,
        LocalDateTime alertaCheckoutEnviadaEn
) {
}
