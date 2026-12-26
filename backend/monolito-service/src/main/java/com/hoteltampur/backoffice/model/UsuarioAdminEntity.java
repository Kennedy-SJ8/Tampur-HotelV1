package com.hoteltampur.backoffice.model;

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
@Table(name = "usuarios_admin")
public class UsuarioAdminEntity implements Persistable<String> {

    private static final ZoneId ZONA_LIMA = ZoneId.of("America/Lima");

    @Id
    private String id;
    private String usuario;
    private String nombre;
    private String passwordHash;
    private String rol; // SUPERADMIN, RECEPCION, HOUSEKEEPING
    private boolean activo = true;
    private LocalDateTime ultimoAcceso;
    private LocalDateTime creadoEn;

    @Transient
    private boolean nuevo = true;

    public UsuarioAdminEntity() {}

    public UsuarioAdminEntity(String id, String usuario, String nombre, String passwordHash, String rol) {
        this.id = id;
        this.usuario = usuario;
        this.nombre = nombre;
        this.passwordHash = passwordHash;
        this.rol = rol;
        this.activo = true;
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
    public String getUsuario() { return usuario; }
    public void setUsuario(String usuario) { this.usuario = usuario; }
    public String getNombre() { return nombre; }
    public void setNombre(String nombre) { this.nombre = nombre; }
    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }
    public String getRol() { return rol; }
    public void setRol(String rol) { this.rol = rol; }
    public boolean isActivo() { return activo; }
    public void setActivo(boolean activo) { this.activo = activo; }
    public LocalDateTime getUltimoAcceso() { return ultimoAcceso; }
    public void setUltimoAcceso(LocalDateTime ultimoAcceso) { this.ultimoAcceso = ultimoAcceso; }
    public LocalDateTime getCreadoEn() { return creadoEn; }
    public void setCreadoEn(LocalDateTime creadoEn) { this.creadoEn = creadoEn; }
}
