package com.hoteltampur.reservas.model;

public record Habitacion(
        String id,
        String tipo,
        double precioNoche,
        String estado,
        int numero,
        int piso,
        String ala,
        String vista,
        int areaM2,
        int capacidad,
        String descripcion
) {
}
