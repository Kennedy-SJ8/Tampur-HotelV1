// SRP: Vistas del Dashboard Ejecutivo (ADR, RevPAR, Ocupación por Piso)
// y Panel de Seguridad RBAC (Usuarios BCrypt + Bitácora de Auditoría).

import { API_BACKOFFICE, fetchAdmin, getAdminProfile } from '../core/apiClient.js';
import { escapeHtml, formatearFechaHora, showToast, svgIcon } from '../core/utils.js';
import { validarCorreo } from '../core/validators.js';
import { exportarReporteExcelProfesional } from '../services/excelReportService.js';

export async function renderDashboardEjecutivo() {
  document.getElementById('dashTitulo').textContent = 'Panel General del Hotel';
  const cont = document.getElementById('dashContenido');
  cont.innerHTML = '<div class="tarjetas-kpi"><div class="kpi"><div class="num">...</div><div class="lbl">Cargando resumen</div></div></div>';

  try {
    const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/dashboard');
    if (!res.ok) throw new Error('bad');
    const d = await res.json();

    const pisosHtml = (d.ocupacionPorPiso || []).map(p => `
      <div class="exec-bar-row">
        <div class="exec-bar-head">
          <span><b>Piso ${Number(p.piso)}</b> · ${Number(p.ocupadas)}/${Number(p.total)} ocupadas (${Number(p.libres)} libres, ${Number(p.limpieza)} limp.)</span>
          <b>${Number(p.ocupacionPct)}%</b>
        </div>
        <div class="exec-progress"><div class="exec-progress-fill" style="width:${Number(p.ocupacionPct)}%"></div></div>
      </div>
    `).join('');

    const catEntries = Object.entries(d.ingresosPorCategoria || {});
    const maxCat = Math.max(1, ...catEntries.map(([, v]) => Number(v || 0)));
    const catHtml = catEntries.map(([cat, val]) => {
      const pct = Math.round((Number(val || 0) / maxCat) * 100);
      return `
        <div class="exec-bar-row">
          <div class="exec-bar-head"><span>${escapeHtml(cat)}</span><b>S/ ${Number(val || 0).toLocaleString('en-US')}</b></div>
          <div class="exec-progress"><div class="exec-progress-fill alt" style="width:${pct}%"></div></div>
        </div>`;
    }).join('');

    const metHtml = Object.entries(d.ingresosPorMetodo || {}).map(([m, val]) => `
      <div class="exec-met-chip">
        <span>${escapeHtml(m.toUpperCase())}</span>
        <b>S/ ${Number(val || 0).toLocaleString('en-US')}</b>
      </div>
    `).join('');

    cont.innerHTML = `
      <div class="tarjetas-kpi">
        <div class="kpi kpi-qr-in"><div class="num">${Number(d.ocupacionPct || 0)}%</div><div class="lbl">Ocupación Actual (${Number(d.habitacionesOcupadas || 0)}/${Number(d.totalHabitaciones || 20)})</div></div>
        <div class="kpi kpi-qr-out"><div class="num">S/ ${Number(d.adr || 0).toLocaleString('en-US')}</div><div class="lbl">Tarifa Promedio / Noche</div></div>
        <div class="kpi kpi-qr-house"><div class="num">S/ ${Number(d.revpar || 0).toLocaleString('en-US')}</div><div class="lbl">Ingreso por Habitación</div></div>
        <div class="kpi"><div class="num">S/ ${Number(d.ingresosConfirmados || 0).toLocaleString('en-US')}</div><div class="lbl">Ingresos Confirmados</div></div>
        <div class="kpi"><div class="num">${Number(d.alojadosAhora || 0)} <small>(${Number(d.personasAhora || 0)} pers.)</small></div><div class="lbl">En Hotel Hoy (QR)</div></div>
        <div class="kpi"><div class="num">${Number(d.checkinsQrHoy || 0)} / ${Number(d.checkoutsQrHoy || 0)}</div><div class="lbl">Check-in / Out QR Hoy</div></div>
      </div>

      <div class="exec-grid">
        <div class="qr-panel-card">
          <div class="qr-panel-head">
            <div>
              <h3>Ocupación en Vivo por Piso</h3>
              <p class="qr-sub">Distribución actual de las 20 habitaciones (Pisos 1–4).</p>
            </div>
            <div class="panel-export-actions">
              <button type="button" class="btn-sm btn-confirmar btn-ico-inline" id="btnExportarExcelExec">${svgIcon('excel')} Excel Ejecutivo (.xlsx)</button>
              <button type="button" class="btn-sm btn-eliminar btn-ico-inline" id="btnExportarCsvBackend">${svgIcon('download')} CSV</button>
            </div>
          </div>
          ${pisosHtml}
        </div>

        <div class="qr-panel-card">
          <div class="qr-panel-head">
            <div>
              <h3>Ingresos por Categoría &amp; Pago</h3>
              <p class="qr-sub">Reservas confirmadas (${Number(d.reservasConfirmadas || 0)}) · Pendientes (${Number(d.reservasPendientes || 0)}).</p>
            </div>
          </div>
          ${catHtml}
          <div class="exec-met-grid">${metHtml}</div>
        </div>
      </div>
    `;

    document.getElementById('btnExportarExcelExec')?.addEventListener('click', e => exportarReporteExcelProfesional(e.currentTarget));
    document.getElementById('btnExportarCsvBackend')?.addEventListener('click', descargarReservasCsvSeguro);
  } catch (e) {
    if (e.message === '401') return;
    cont.innerHTML = '<div class="qr-alert warn">No se pudo cargar el resumen en este momento.</div>';
  }
}

async function descargarReservasCsvSeguro() {
  try {
    const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/export/reservas.csv');
    if (!res.ok) throw new Error('err');
    const csv = await res.text();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `HotelTampur-Reservas-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    showToast('Reporte CSV descargado correctamente.', 'ok');
  } catch (e) {
    if (e.message !== '401') showToast('No se pudo exportar el CSV.', 'err');
  }
}

export async function renderSeguridadAdmin() {
  const perfil = getAdminProfile() || { usuario: 'admin', nombre: 'Administrador', rol: 'SUPERADMIN' };
  const esSuper = perfil.rol === 'SUPERADMIN';
  document.getElementById('dashTitulo').textContent = esSuper ? 'Usuarios, Roles y Seguridad' : 'Mi Cuenta y Seguridad';
  const cont = document.getElementById('dashContenido');

  const resumenMiRol = {
    RECEPCION: 'Acceso asignado: Escáner Check-in / Check-out QR, Monitoreo de reservas, Calendario, Plano de habitaciones y Supervisión de limpieza.',
    CAJA: 'Acceso asignado: Panel General del Hotel, Caja e ingresos, consulta de reservas y exportación de reportes Excel / CSV.',
    HOUSEKEEPING: 'Acceso asignado: Limpieza del día y actualización de estado en el Plano de habitaciones.'
  };

  cont.innerHTML = `
    <div class="${esSuper ? 'exec-grid' : ''}" style="${esSuper ? '' : 'max-width:560px;margin:0 auto;'}">
      <div class="qr-panel-card">
        <div class="qr-panel-head">
          <div>
            <h3>Mi Cuenta</h3>
            <p class="qr-sub">Usuario: <b>${escapeHtml(perfil.usuario)}</b> · Perfil: <span class="badge-estadia in">${escapeHtml(perfil.rol)}</span></p>
          </div>
        </div>
        ${!esSuper && resumenMiRol[perfil.rol] ? `<p class="panel-hint" style="margin:0 0 16px;">${escapeHtml(resumenMiRol[perfil.rol])}</p>` : ''}
        <h4 style="font-size:.95rem;margin-bottom:10px;">Cambiar mi contraseña</h4>
        <div class="campo-form"><label>Contraseña actual</label><input type="password" id="secClaveActual" placeholder="••••••••"></div>
        <div class="campo-form"><label>Nueva contraseña (mín. 8 caracteres)</label><input type="password" id="secClaveNueva" placeholder="Mínimo 8 caracteres"></div>
        <button type="button" class="btn btn-primario" id="btnCambiarMiClave">Actualizar contraseña</button>

        <hr style="border:none;border-top:1px solid var(--border-subtle);margin:20px 0 16px;">
        <h4 style="font-size:.95rem;margin-bottom:8px;">Mi correo de recuperación</h4>
        <div class="campo-form"><label>Correo electrónico (para "¿Olvidó su contraseña?")</label><input type="email" id="secMiCorreo" placeholder="micorreo@hotel.com"></div>
        <button type="button" class="btn-sm btn-confirmar" id="btnGuardarMiCorreo" style="padding:10px 16px;">Guardar correo de recuperación</button>
      </div>

      ${esSuper ? `
      <div class="qr-panel-card">
        <div class="qr-panel-head">
          <div>
            <h3>Crear Usuario del Personal</h3>
            <p class="qr-sub">Cree cuentas individuales con correo para recuperar contraseña.</p>
          </div>
        </div>
        <div class="fila">
          <div class="campo-form"><label>Usuario</label><input type="text" id="newUsrUser" placeholder="recepcion1"></div>
          <div class="campo-form"><label>Perfil (Responsabilidad)</label>
            <select id="newUsrRol">
              <option value="RECEPCION">RECEPCION — QR, Reservas, Calendario y Plano</option>
              <option value="CAJA">CAJA — Resumen, Caja y Reportes</option>
              <option value="HOUSEKEEPING">HOUSEKEEPING — Limpieza y Estado de Habitaciones</option>
              <option value="SUPERADMIN">SUPERADMIN — Control Total</option>
            </select>
          </div>
        </div>
        <div class="fila">
          <div class="campo-form"><label>Nombre completo</label><input type="text" id="newUsrNombre" placeholder="María Quispe"></div>
          <div class="campo-form"><label>Correo electrónico (recuperación)</label><input type="email" id="newUsrCorreo" placeholder="maria@hoteltampur.com"></div>
        </div>
        <div class="campo-form"><label>Contraseña inicial (mín. 8 caracteres)</label><input type="password" id="newUsrClave" placeholder="Mínimo 8 caracteres"></div>
        <button type="button" class="btn btn-primario" id="btnCrearOperador">Crear usuario</button>
      </div>` : ''}
    </div>

    ${esSuper ? `
    <div class="qr-panel-card" style="margin-top:20px;">
      <div class="qr-panel-head">
        <div>
          <h3>Permisos por Perfil de Usuario</h3>
          <p class="qr-sub">Visible solo para el administrador principal. Cada miembro del equipo únicamente ve sus propios módulos.</p>
        </div>
      </div>
      <div class="tabla-wrap">
        <table class="tabla tabla-responsive-cards">
          <thead>
            <tr><th>Perfil</th><th>Resumen &amp; Caja</th><th>Check-in/Out QR</th><th>Reservas</th><th>Calendario &amp; Plano</th><th>Limpieza</th><th>Tarifas / Equipo</th></tr>
          </thead>
          <tbody>
            <tr><td data-label="Perfil"><span class="badge-estadia in">SUPERADMIN</span></td><td data-label="Resumen & Caja">Total + Excel</td><td data-label="Check-in/Out QR">Total</td><td data-label="Reservas">Total + Eliminar</td><td data-label="Calendario & Plano">Total</td><td data-label="Limpieza">Total</td><td data-label="Tarifas / Equipo"><b>Control Total</b></td></tr>
            <tr><td data-label="Perfil"><span class="badge-estadia out">RECEPCION</span></td><td data-label="Resumen & Caja">—</td><td data-label="Check-in/Out QR">Escanear In/Out</td><td data-label="Reservas">Confirmar / Cancelar / Hab.</td><td data-label="Calendario & Plano">Total</td><td data-label="Limpieza">Supervisión</td><td data-label="Tarifas / Equipo">Solo mi cuenta</td></tr>
            <tr><td data-label="Perfil"><span class="badge-estadia pend">CAJA</span></td><td data-label="Resumen & Caja">Total + Excel</td><td data-label="Check-in/Out QR">—</td><td data-label="Reservas">Solo lectura</td><td data-label="Calendario & Plano">—</td><td data-label="Limpieza">—</td><td data-label="Tarifas / Equipo">Solo mi cuenta</td></tr>
            <tr><td data-label="Perfil"><span class="chip-metodo">HOUSEKEEPING</span></td><td data-label="Resumen & Caja">—</td><td data-label="Check-in/Out QR">—</td><td data-label="Reservas">—</td><td data-label="Calendario & Plano">Solo Plano</td><td data-label="Limpieza">Iniciar / Completar</td><td data-label="Tarifas / Equipo">Solo mi cuenta</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="qr-panel-card" style="margin-top:20px;">
      <div class="qr-panel-head"><div><h3>Equipo Registrado</h3><p class="qr-sub">Administre los accesos activos y correos de recuperación del personal.</p></div></div>
      <div id="secUsuariosTable">Cargando usuarios...</div>
    </div>

    <div class="qr-panel-card" style="margin-top:20px;">
      <div class="qr-panel-head"><div><h3>Historial de Movimientos</h3><p class="qr-sub">Muestra la última operación realizada en cada reserva, habitación o cuenta.</p></div></div>
      <div id="secAuditTable">Cargando historial...</div>
    </div>` : ''}
  `;

  document.getElementById('btnCambiarMiClave')?.addEventListener('click', async () => {
    const claveActual = document.getElementById('secClaveActual').value;
    const claveNueva = document.getElementById('secClaveNueva').value;
    if (!claveActual || !claveNueva) {
      showToast('Complete la contraseña actual y la nueva contraseña.', 'warn');
      return;
    }
    if (claveNueva.length < 8) {
      showToast('La nueva contraseña debe tener al menos 8 caracteres.', 'warn');
      return;
    }
    if (claveNueva === claveActual) {
      showToast('La nueva contraseña debe ser diferente a la actual.', 'warn');
      return;
    }
    try {
      const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios/mi-clave', {
        method: 'PATCH',
        body: JSON.stringify({ claveActual, claveNueva })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showToast(data.error || 'No se pudo actualizar la clave.', 'err'); return; }
      document.getElementById('secClaveActual').value = '';
      document.getElementById('secClaveNueva').value = '';
      showToast('Contraseña actualizada correctamente.', 'ok');
    } catch (e) {}
  });

  document.getElementById('btnGuardarMiCorreo')?.addEventListener('click', async () => {
    const correo = (document.getElementById('secMiCorreo')?.value || '').trim();
    const vc = validarCorreo(correo);
    if (!vc.ok) { showToast(vc.error, 'warn'); return; }
    try {
      const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios/mi-correo', {
        method: 'PATCH',
        body: JSON.stringify({ correo })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { showToast(data.error || 'No se pudo actualizar el correo.', 'err'); return; }
      showToast('Correo de recuperación guardado.', 'ok');
      if (esSuper) cargarUsuariosYAuditoria();
    } catch (e) {}
  });

  if (esSuper) {
    document.getElementById('btnCrearOperador')?.addEventListener('click', async () => {
      const usuario = document.getElementById('newUsrUser').value.trim();
      const nombre = document.getElementById('newUsrNombre').value.trim();
      const correo = document.getElementById('newUsrCorreo').value.trim();
      const clave = document.getElementById('newUsrClave').value;
      const rol = document.getElementById('newUsrRol').value;
      if (!/^[a-zA-Z0-9._-]{3,30}$/.test(usuario)) {
        showToast('El usuario debe tener entre 3 y 30 caracteres (letras, números o punto).', 'warn');
        return;
      }
      if (nombre.length < 3) {
        showToast('Ingrese el nombre completo del operador (mín. 3 caracteres).', 'warn');
        return;
      }
      const vc = validarCorreo(correo);
      if (!vc.ok) {
        showToast(vc.error, 'warn');
        return;
      }
      if (clave.length < 8) {
        showToast('La contraseña inicial debe tener al menos 8 caracteres.', 'warn');
        return;
      }
      try {
        const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios', {
          method: 'POST',
          body: JSON.stringify({ usuario, nombre, correo, clave, rol })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showToast(data.error || 'No se pudo crear el usuario.', 'err'); return; }
        showToast(`Operador ${usuario} (${rol}) creado con correo ${correo}.`, 'ok');
        renderSeguridadAdmin();
      } catch (e) {}
    });

    await cargarUsuariosYAuditoria();
  }
}

async function cargarUsuariosYAuditoria() {
  try {
    const [resUsr, resAud] = await Promise.all([
      fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios'),
      fetchAdmin(API_BACKOFFICE + '/api/admin/auditoria')
    ]);

    const usrWrap = document.getElementById('secUsuariosTable');
    if (usrWrap && resUsr.ok) {
      const usuarios = await resUsr.json();
      usrWrap.innerHTML = `
        <div class="tabla-wrap"><table class="tabla tabla-responsive-cards">
          <thead><tr><th>Usuario</th><th>Nombre</th><th>Correo (Recuperación)</th><th>Rol</th><th>Estado</th><th>Último Acceso</th><th>Acciones</th></tr></thead>
          <tbody>${usuarios.map(u => `
            <tr>
              <td data-label="Usuario"><b>${escapeHtml(u.usuario)}</b></td>
              <td data-label="Nombre">${escapeHtml(u.nombre)}</td>
              <td data-label="Correo">${u.correo ? escapeHtml(u.correo) : '<span style="color:#d97706;font-weight:600;">Sin correo</span>'}</td>
              <td data-label="Rol"><span class="badge-estadia ${u.rol === 'SUPERADMIN' ? 'in' : 'out'}">${escapeHtml(u.rol)}</span></td>
              <td data-label="Estado"><span class="estado ${u.activo ? 'Confirmada' : 'Cancelada'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
              <td data-label="Último Acceso">${escapeHtml(formatearFechaHora(u.ultimoAcceso))}</td>
              <td data-label="Acciones" class="td-acciones">
                <div class="res-actions-grid">
                  <button class="btn-sm btn-eliminar" data-edit-correo-usr="${escapeHtml(u.id)}" data-curr-correo="${escapeHtml(u.correo || '')}">Editar correo</button>
                  <button class="btn-sm ${u.activo ? 'btn-cancelar' : 'btn-confirmar'}" data-toggle-usr="${escapeHtml(u.id)}" data-next-activo="${!u.activo}">${u.activo ? 'Desactivar' : 'Activar'}</button>
                </div>
              </td>
            </tr>`).join('')}
          </tbody>
        </table></div>`;

      usrWrap.querySelectorAll('[data-edit-correo-usr]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const nuevo = prompt('Ingrese el correo electrónico de recuperación para este operador:', btn.dataset.currCorreo || '');
          if (nuevo === null) return;
          const vc = validarCorreo(nuevo);
          if (!vc.ok) { showToast(vc.error, 'warn'); return; }
          const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios/' + encodeURIComponent(btn.dataset.editCorreoUsr) + '/correo', {
            method: 'PATCH',
            body: JSON.stringify({ correo: nuevo.trim() })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) showToast(data.error || 'Error actualizando correo.', 'err');
          else { showToast('Correo del operador actualizado.', 'ok'); cargarUsuariosYAuditoria(); }
        });
      });

      usrWrap.querySelectorAll('[data-toggle-usr]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const res = await fetchAdmin(API_BACKOFFICE + '/api/admin/usuarios/' + encodeURIComponent(btn.dataset.toggleUsr) + '/estado', {
            method: 'PATCH',
            body: JSON.stringify({ activo: btn.dataset.nextActivo === 'true' })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) showToast(data.error || 'Error cambiando estado.', 'err');
          else { showToast('Estado de cuenta actualizado.', 'ok'); cargarUsuariosYAuditoria(); }
        });
      });
    }

    const audWrap = document.getElementById('secAuditTable');
    if (audWrap && resAud.ok) {
      const logs = await resAud.json();
      audWrap.innerHTML = `
        <div class="tabla-wrap"><table class="tabla tabla-responsive-cards">
          <thead><tr><th>Fecha / Hora (Perú)</th><th>Usuario</th><th>Rol</th><th>Acción</th><th>Recurso</th><th>Detalle</th><th>IP</th></tr></thead>
          <tbody>${logs.map(l => `
            <tr>
              <td data-label="Fecha / Hora">${escapeHtml(formatearFechaHora(l.creadoEn))}</td>
              <td data-label="Usuario"><b>${escapeHtml(l.usuario)}</b></td>
              <td data-label="Rol">${escapeHtml(l.rol || '')}</td>
              <td data-label="Acción"><span class="chip-metodo">${escapeHtml(l.accion)}</span></td>
              <td data-label="Recurso">${escapeHtml(l.recurso || '—')}</td>
              <td data-label="Detalle">${escapeHtml(l.detalle || '—')}</td>
              <td data-label="IP"><small>${escapeHtml(l.ip || '—')}</small></td>
            </tr>`).join('')}
          </tbody>
        </table></div>`;
    }
  } catch (e) {}
}
