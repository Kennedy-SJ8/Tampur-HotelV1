package com.hoteltampur.backoffice.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "limpieza_diaria")
public class LimpiezaDiariaEntity implements Persistable<String> {

    private static final ZoneId ZONA_LIMA = ZoneId.of("America/Lima");

    @Id
    private String id;
    private LocalDate fecha;
    private String habitacionId;
    private int numero;
    private boolean limpiada;
    private String estadoFlujo; // pendiente, en_curso, completada
    private String horaInicio;
    private String horaFin;
    private LocalDateTime actualizadoEn;

    @Transient
    private boolean nuevo = true;

    public LimpiezaDiariaEntity() {}

    public LimpiezaDiariaEntity(String id, LocalDate fecha, String habitacionId, int numero) {
        this.id = id;
        this.fecha = fecha;
        this.habitacionId = habitacionId;
        this.numero = numero;
        this.limpiada = false;
        this.estadoFlujo = "pendiente";
        this.actualizadoEn = LocalDateTime.now(ZONA_LIMA);
        this.nuevo = true;
    }

    @Override
    public String getId() { return id; }

    @Override
    public boolean isNew() { return nuevo; }

    @PostLoad
    @PostPersist
    public void marcarComoPersistida() { this.nuevo = false; }

    public void setId(String id) { this.id = id; }
    public LocalDate getFecha() { return fecha; }
    public void setFecha(LocalDate fecha) { this.fecha = fecha; }
    public String getHabitacionId() { return habitacionId; }
    public void setHabitacionId(String habitacionId) { this.habitacionId = habitacionId; }
    public int getNumero() { return numero; }
    public void setNumero(int numero) { this.numero = numero; }
    public boolean isLimpiada() { return limpiada; }
    public void setLimpiada(boolean limpiada) { this.limpiada = limpiada; }
    public String getEstadoFlujo() { return estadoFlujo; }
    public void setEstadoFlujo(String estadoFlujo) { this.estadoFlujo = estadoFlujo; }
    public String getHoraInicio() { return horaInicio; }
    public void setHoraInicio(String horaInicio) { this.horaInicio = horaInicio; }
    public String getHoraFin() { return horaFin; }
    public void setHoraFin(String horaFin) { this.horaFin = horaFin; }
    public LocalDateTime getActualizadoEn() { return actualizadoEn; }
    public void setActualizadoEn(LocalDateTime actualizadoEn) { this.actualizadoEn = actualizadoEn; }
}
