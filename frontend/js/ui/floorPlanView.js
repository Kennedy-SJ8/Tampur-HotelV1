// SRP + OCP: Plano Arquitectónico Interactivo por Pisos (1–4) con Ala Norte, Pasillo Central y Ala Sur.
// Reutilizable tanto en la Web Pública (selección de habitación) como en el Backoffice Admin (operación).

import { escapeHtml, svgIcon } from '../core/utils.js';
import { PISOS_META, formatearPrecio } from '../services/hotelCatalog.js';

const TIPO_CLASS = {
  Simple: 'cat-simple',
  Matrimonial: 'cat-matrimonial',
  Queen: 'cat-queen',
  King: 'cat-king'
};

export function createFloorPlanController({ containerId, mode = 'public', onSelectRoom, onChangeStatus }) {
  let state = {
    rooms: [],
    pisoActivo: mode === 'public' ? 1 : 0, // 0 = todos los pisos (admin)
    tipoFiltro: '',
    estadoFiltro: '',
    desdeServidor: true
  };

  function setData(rooms, desdeServidor = true) {
    state.rooms = Array.isArray(rooms) ? rooms : [];
    state.desdeServidor = desdeServidor;
    render();
  }

  function renderRoomCard(h) {
    const idSafe = escapeHtml(h.id);
    const tipoSafe = escapeHtml(h.tipo);
    const estadoSafe = escapeHtml(h.estado || 'Libre');
    const catCls = TIPO_CLASS[h.tipo] || 'cat-simple';
    const precioTxt = formatearPrecio(h.precioNoche || 0);
    const vistaSafe = escapeHtml(h.vista || 'Vista Andina');
    const areaTxt = `${Number(h.areaM2 || 22)} m²`;
    const capTxt = `${Number(h.capacidad || (h.tipo === 'Simple' ? 1 : 2))} huésp.`;

    if (mode === 'public') {
      const disponible = estadoSafe === 'Libre';
      const estadoLabel = disponible ? 'Disponible' : (estadoSafe === 'Ocupada' ? 'Ocupada' : 'En preparación');
      return `
        <article class="arch-room arch-room-public estado-${estadoSafe} ${disponible ? 'clickable' : 'disabled'}"
                 data-room-id="${idSafe}" data-room-tipo="${tipoSafe}">
          <div class="arch-room-head">
            <span class="arch-room-num">${escapeHtml(h.numero || h.id)}</span>
            <span class="arch-cat-pill ${catCls}">${tipoSafe}</span>
          </div>
          <div class="arch-room-vista">${vistaSafe}</div>
          <div class="arch-room-specs">
            <span class="ico-spec">${svgIcon('ruler')} ${areaTxt}</span>
            <span class="ico-spec">${svgIcon('user')} ${capTxt}</span>
          </div>
          <p class="arch-room-desc">${escapeHtml(h.descripcion || '')}</p>
          <div class="arch-room-foot">
            <div class="arch-room-price"><b>${escapeHtml(precioTxt)}</b><small>/noche</small></div>
            ${disponible
              ? `<button type="button" class="arch-btn-book" data-book-id="${idSafe}">Elegir ↗</button>`
              : `<span class="arch-status-pill st-${estadoSafe}">${estadoLabel}</span>`}
          </div>
        </article>`;
    }

    // Modo Admin (operativo completo)
    const limpBadge = h.limpieza === 'bloqueada'
      ? `<span class="arch-limp locked btn-ico-inline" title="Limpieza bloqueada mientras el huésped ocupa la habitación">${svgIcon('lock')} En uso</span>`
      : h.limpieza === 'limpiada'
        ? `<span class="arch-limp ok btn-ico-inline" title="Limpiada hoy">${svgIcon('check')} Limpia</span>`
        : h.limpieza === 'pendiente'
          ? `<span class="arch-limp pend btn-ico-inline" title="Pendiente de limpieza (post Check-out)">${svgIcon('sparkles')} Limpiar</span>`
          : '';

    const docBadge = h.documentoActual
      ? `${escapeHtml(h.tipoDocumentoActual || 'DNI')}: ${escapeHtml(h.documentoActual)} · `
      : '';
    const huespedHtml = h.huespedActual
      ? `<div class="arch-guest-box">
           <span class="arch-guest-name btn-ico-inline">${svgIcon('user')} ${escapeHtml(h.huespedActual)}</span>
           <span class="arch-guest-meta">${docBadge}${escapeHtml(h.codigoReservaActual || '')}${h.estadoEstadiaActual === 'CHECKED_IN' ? ' · <b>QR In-House</b>' : ''}</span>
         </div>`
      : `<div class="arch-guest-empty">${vistaSafe} · ${areaTxt}</div>`;

    return `
      <article class="arch-room arch-room-admin estado-${estadoSafe}">
        <div class="arch-room-head">
          <div>
            <span class="arch-room-num">${escapeHtml(h.numero || h.id)}</span>
            <span class="arch-cat-pill ${catCls}">${tipoSafe}</span>
          </div>
          ${limpBadge}
        </div>
        ${huespedHtml}
        <div class="arch-admin-meta">
          <span>S/ ${Number(h.precioNoche || 0)}/noche</span>
          <span>${capTxt}</span>
        </div>
        <div class="arch-state-bar">
          <select class="arch-state-select st-${estadoSafe}" data-status-room="${idSafe}" aria-label="Estado habitación ${idSafe}">
            <option value="Libre" ${estadoSafe === 'Libre' ? 'selected' : ''}>Libre</option>
            <option value="Ocupada" ${estadoSafe === 'Ocupada' ? 'selected' : ''}>Ocupada</option>
            <option value="Limpieza" ${estadoSafe === 'Limpieza' ? 'selected' : ''}>Limpieza</option>
            <option value="Mantenimiento" ${estadoSafe === 'Mantenimiento' ? 'selected' : ''}>Mantenimiento</option>
          </select>
        </div>
      </article>`;
  }

  function renderFloorBlock(pisoNum, roomsDelPiso) {
    const meta = PISOS_META[pisoNum] || { nombre: `Piso ${pisoNum}`, subtitulo: '', altura: `Nivel ${pisoNum}` };
    const norte = roomsDelPiso.filter(r => (r.ala || 'Norte').toLowerCase() !== 'sur');
    const sur = roomsDelPiso.filter(r => (r.ala || '').toLowerCase() === 'sur');
    const libres = roomsDelPiso.filter(r => r.estado === 'Libre').length;

    return `
      <div class="arch-floor-blueprint">
        <div class="arch-floor-header">
          <div>
            <h4>${escapeHtml(meta.nombre)}</h4>
            <p>${escapeHtml(meta.subtitulo)}</p>
          </div>
          <div class="arch-floor-badges">
            <span class="arch-floor-tag">${escapeHtml(meta.altura)}</span>
            <span class="arch-floor-avail">${libres}/${roomsDelPiso.length} disponibles</span>
          </div>
        </div>

        ${norte.length ? `
          <div class="arch-wing-label"><span>▲ ALA NORTE · Vista Cordillera / Jardín</span></div>
          <div class="arch-wing-grid">${norte.map(renderRoomCard).join('')}</div>
        ` : ''}

        <div class="arch-corridor">
          <span class="corridor-node btn-ico-inline">${svgIcon('stairs')} Escaleras</span>
          <span class="corridor-line">PASILLO CENTRAL · PISO ${pisoNum}</span>
          <span class="corridor-node btn-ico-inline">${svgIcon('elevator')} Ascensor</span>
        </div>

        ${sur.length ? `
          <div class="arch-wing-label"><span>▼ ALA SUR · Balcones / Valle San Mateo</span></div>
          <div class="arch-wing-grid">${sur.map(renderRoomCard).join('')}</div>
        ` : ''}
      </div>`;
  }

  function render() {
    const cont = document.getElementById(containerId);
    if (!cont) return;

    const all = state.rooms;
    const pisosDisponibles = [...new Set(all.map(r => Number(r.piso || 1)))].sort((a, b) => a - b);

    const filtradas = all.filter(r => {
      if (state.pisoActivo > 0 && Number(r.piso) !== state.pisoActivo) return false;
      if (state.tipoFiltro && r.tipo !== state.tipoFiltro) return false;
      if (state.estadoFiltro && r.estado !== state.estadoFiltro) return false;
      return true;
    });

    const pisosMostrar = state.pisoActivo > 0
      ? [state.pisoActivo]
      : pisosDisponibles;

    const contar = est => all.filter(r => r.estado === est).length;
    const ocupadas = contar('Ocupada');
    const pctOcup = all.length ? Math.round((ocupadas / all.length) * 100) : 0;

    const kpisAdminHtml = mode === 'admin' ? `
      <div class="tarjetas-kpi">
        <div class="kpi"><div class="num">${ocupadas}/${all.length}</div><div class="lbl">Ocupación (${pctOcup}%)</div></div>
        <div class="kpi"><div class="num">${contar('Libre')}</div><div class="lbl">Libres</div></div>
        <div class="kpi"><div class="num">${contar('Limpieza')}</div><div class="lbl">En limpieza</div></div>
        <div class="kpi"><div class="num">${contar('Mantenimiento')}</div><div class="lbl">Mantenimiento</div></div>
        <div class="kpi"><div class="num">${all.filter(r => r.limpieza === 'pendiente').length}</div><div class="lbl">Limpieza pend.</div></div>
      </div>` : '';

    const floorTabsHtml = `
      <div class="arch-floor-tabs">
        ${mode === 'admin' ? `<button type="button" class="arch-tab ${state.pisoActivo === 0 ? 'activo' : ''}" data-floor-tab="0">Todos (${all.length})</button>` : ''}
        ${pisosDisponibles.map(p => {
          const delPiso = all.filter(r => Number(r.piso) === p);
          const libres = delPiso.filter(r => r.estado === 'Libre').length;
          return `<button type="button" class="arch-tab ${state.pisoActivo === p ? 'activo' : ''}" data-floor-tab="${p}">
            Piso ${p} <small>${libres}/${delPiso.length}</small>
          </button>`;
        }).join('')}
      </div>`;

    const tipoChipsHtml = `
      <div class="arch-filter-chips">
        ${['', 'Simple', 'Matrimonial', 'Queen', 'King'].map(tp => `
          <button type="button" class="arch-chip ${state.tipoFiltro === tp ? 'activo' : ''}" data-type-chip="${tp}">
            ${tp || 'Todas las categorías'}
          </button>`).join('')}
        ${mode === 'admin' ? `
          <select class="arch-status-filter" data-admin-status-filter>
            <option value="" ${!state.estadoFiltro ? 'selected' : ''}>Todos los estados</option>
            <option value="Libre" ${state.estadoFiltro === 'Libre' ? 'selected' : ''}>Libre</option>
            <option value="Ocupada" ${state.estadoFiltro === 'Ocupada' ? 'selected' : ''}>Ocupada</option>
            <option value="Limpieza" ${state.estadoFiltro === 'Limpieza' ? 'selected' : ''}>Limpieza</option>
            <option value="Mantenimiento" ${state.estadoFiltro === 'Mantenimiento' ? 'selected' : ''}>Mantenimiento</option>
          </select>` : ''}
      </div>`;

    const blueprintsHtml = pisosMostrar.map(p => {
      const subset = filtradas.filter(r => Number(r.piso) === p);
      if (!subset.length) return '';
      return renderFloorBlock(p, subset);
    }).filter(Boolean).join('') || '<div class="arch-empty">No hay habitaciones que coincidan con el filtro seleccionado.</div>';

    cont.innerHTML = `
      ${kpisAdminHtml}
      <div class="arch-toolbar">
        ${floorTabsHtml}
        ${tipoChipsHtml}
      </div>
      <div class="arch-blueprints-stack">${blueprintsHtml}</div>
      ${mode === 'admin' && !state.desdeServidor ? '<p style="color:#d97706;margin-top:12px;font-size:.84rem">Sin conexión al servidor: cambios guardados temporalmente en este dispositivo.</p>' : ''}
    `;

    // Delegación limpia de eventos
    cont.querySelectorAll('[data-floor-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pisoActivo = Number(btn.dataset.floorTab);
        render();
      });
    });

    cont.querySelectorAll('[data-type-chip]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.tipoFiltro = btn.dataset.typeChip;
        render();
      });
    });

    const stFilter = cont.querySelector('[data-admin-status-filter]');
    if (stFilter) {
      stFilter.addEventListener('change', () => {
        state.estadoFiltro = stFilter.value;
        render();
      });
    }

    if (mode === 'public' && typeof onSelectRoom === 'function') {
      cont.querySelectorAll('[data-book-id]').forEach(btn => {
        btn.addEventListener('click', e => {
          e.stopPropagation();
          const room = all.find(r => String(r.id) === btn.dataset.bookId);
          if (room) onSelectRoom(room);
        });
      });
      cont.querySelectorAll('.arch-room-public.clickable').forEach(card => {
        card.addEventListener('click', () => {
          const room = all.find(r => String(r.id) === card.dataset.roomId);
          if (room) onSelectRoom(room);
        });
      });
    }

    if (mode === 'admin' && typeof onChangeStatus === 'function') {
      cont.querySelectorAll('[data-status-room]').forEach(sel => {
        sel.addEventListener('change', () => {
          onChangeStatus(sel.dataset.statusRoom, sel.value, state.desdeServidor);
        });
      });
    }
  }

  return { setData, render };
}
