package com.hoteltampur.reservas.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "habitaciones")
public class HabitacionEntity {

    @Id
    private String id;
    private String tipo;
    private double precioNoche;
    private String estado;
    private Integer numero;
    private Integer piso;
    private String ala;
    private String vista;
    private Integer areaM2;
    private Integer capacidad;
    private String descripcion;

    public HabitacionEntity() {}

    public HabitacionEntity(String id, String tipo, double precioNoche, String estado,
                            int numero, int piso, String ala, String vista,
                            int areaM2, int capacidad, String descripcion) {
        this.id = id;
        this.tipo = tipo;
        this.precioNoche = precioNoche;
        this.estado = estado;
        this.numero = numero;
        this.piso = piso;
        this.ala = ala;
        this.vista = vista;
        this.areaM2 = areaM2;
        this.capacidad = capacidad;
        this.descripcion = descripcion;
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getTipo() { return tipo; }
    public void setTipo(String tipo) { this.tipo = tipo; }

    public double getPrecioNoche() { return precioNoche; }
    public void setPrecioNoche(double precioNoche) { this.precioNoche = precioNoche; }

    public String getEstado() { return estado; }
    public void setEstado(String estado) { this.estado = estado; }

    public int getNumeroSeguro() {
        if (numero != null && numero > 0) return numero;
        try { return Integer.parseInt(id); } catch (Exception e) { return 100; }
    }
    public Integer getNumero() { return numero; }
    public void setNumero(Integer numero) { this.numero = numero; }

    public int getPisoSeguro() {
        if (piso != null && piso > 0) return piso;
        return Math.max(1, getNumeroSeguro() / 100);
    }
    public Integer getPiso() { return piso; }
    public void setPiso(Integer piso) { this.piso = piso; }

    public String getAla() { return (ala == null || ala.isBlank()) ? "Norte" : ala; }
    public void setAla(String ala) { this.ala = ala; }

    public String getVista() { return vista != null ? vista : "Vista a la Montaña"; }
    public void setVista(String vista) { this.vista = vista; }

    public Integer getAreaM2() { return areaM2 != null ? areaM2 : 22; }
    public void setAreaM2(Integer areaM2) { this.areaM2 = areaM2; }

    public Integer getCapacidad() { return capacidad != null ? capacidad : ("Simple".equalsIgnoreCase(tipo) ? 1 : 2); }
    public void setCapacidad(Integer capacidad) { this.capacidad = capacidad; }

    public String getDescripcion() { return descripcion != null ? descripcion : ""; }
    public void setDescripcion(String descripcion) { this.descripcion = descripcion; }

    public Habitacion toRecord() {
        return new Habitacion(
                id,
                tipo,
                precioNoche,
                estado,
                getNumeroSeguro(),
                getPisoSeguro(),
                getAla(),
                getVista(),
                getAreaM2(),
                getCapacidad(),
                getDescripcion()
        );
    }
}
