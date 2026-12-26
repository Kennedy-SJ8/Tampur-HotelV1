package com.hoteltampur.reservas.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

import java.time.LocalDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "eventos_qr")
public class EventoQrEntity implements Persistable<String> {

    private static final ZoneId ZONA_LIMA = ZoneId.of("America/Lima");

    @Id
    private String id;
    private String codigoReserva;
    private String qrToken;
    private String tipoEvento;      // CHECK_IN, CHECK_OUT
    private String huespedNombre;
    private String huespedDni;
    private String tipoHabitacion;
    private String numeroHabitacion;
    private int huespedes;
    private String operador;
    private String metodoEscaneo;   // QR_CAMARA, MANUAL, LECTOR_USB
    private String observacion;
    private LocalDateTime creadoEn;

    @Transient
    private boolean nuevo = true;

    public EventoQrEntity() {}

    public EventoQrEntity(String id, String codigoReserva, String qrToken, String tipoEvento,
                          String huespedNombre, String huespedDni, String tipoHabitacion,
                          String numeroHabitacion, int huespedes, String operador,
                          String metodoEscaneo, String observacion) {
        this.id = id;
        this.codigoReserva = codigoReserva;
        this.qrToken = qrToken;
        this.tipoEvento = tipoEvento;
        this.huespedNombre = huespedNombre;
        this.huespedDni = huespedDni;
        this.tipoHabitacion = tipoHabitacion;
        this.numeroHabitacion = numeroHabitacion;
        this.huespedes = huespedes > 0 ? huespedes : 1;
        this.operador = operador;
        this.metodoEscaneo = metodoEscaneo;
        this.observacion = observacion;
        this.creadoEn = LocalDateTime.now(ZONA_LIMA);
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
    public String getCodigoReserva() { return codigoReserva; }
    public void setCodigoReserva(String codigoReserva) { this.codigoReserva = codigoReserva; }
    public String getQrToken() { return qrToken; }
    public void setQrToken(String qrToken) { this.qrToken = qrToken; }
    public String getTipoEvento() { return tipoEvento; }
    public void setTipoEvento(String tipoEvento) { this.tipoEvento = tipoEvento; }
    public String getHuespedNombre() { return huespedNombre; }
    public void setHuespedNombre(String huespedNombre) { this.huespedNombre = huespedNombre; }
    public String getHuespedDni() { return huespedDni; }
    public void setHuespedDni(String huespedDni) { this.huespedDni = huespedDni; }
    public String getTipoHabitacion() { return tipoHabitacion; }
    public void setTipoHabitacion(String tipoHabitacion) { this.tipoHabitacion = tipoHabitacion; }
    public String getNumeroHabitacion() { return numeroHabitacion; }
    public void setNumeroHabitacion(String numeroHabitacion) { this.numeroHabitacion = numeroHabitacion; }
    public int getHuespedes() { return huespedes; }
    public void setHuespedes(int huespedes) { this.huespedes = huespedes; }
    public String getOperador() { return operador; }
    public void setOperador(String operador) { this.operador = operador; }
    public String getMetodoEscaneo() { return metodoEscaneo; }
    public void setMetodoEscaneo(String metodoEscaneo) { this.metodoEscaneo = metodoEscaneo; }
    public String getObservacion() { return observacion; }
    public void setObservacion(String observacion) { this.observacion = observacion; }
    public LocalDateTime getCreadoEn() { return creadoEn; }
    public void setCreadoEn(LocalDateTime creadoEn) { this.creadoEn = creadoEn; }
}
