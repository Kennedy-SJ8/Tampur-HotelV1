package com.hoteltampur.reservas.model;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Datos que envía el frontend para crear una reserva (con Jakarta Bean Validation).
 */
public record ReservaRequest(
        @NotBlank(message = "El tipo de habitación es obligatorio.")
        String tipoHabitacion,

        @NotBlank(message = "El nombre completo es obligatorio.")
        @Size(min = 3, max = 120, message = "El nombre debe tener entre 3 y 120 caracteres.")
        String nombre,

        @NotBlank(message = "El DNI, RUC o pasaporte es obligatorio.")
        @Size(min = 6, max = 12, message = "El documento debe tener entre 6 y 12 caracteres.")
        String dni,

        String tipoDocumento,
        Boolean documentoVerificado,

        @Email(message = "El correo no tiene un formato válido.")
        String correo,

        @Size(max = 20, message = "Teléfono demasiado largo.")
        String telefono,

        @NotNull(message = "La fecha de llegada es obligatoria.")
        LocalDate fechaEntrada,

        @NotNull(message = "La fecha de salida es obligatoria.")
        LocalDate fechaSalida,

        String metodoPago,

        @Min(value = 1, message = "Mínimo 1 huésped.")
        @Max(value = 4, message = "Máximo 4 huéspedes.")
        Integer huespedes,

        String idempotencyKey,
        String numeroHabitacionPreferida
) {
}
