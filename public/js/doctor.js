(function () {
  function $(id) { return document.getElementById(id); }
  function getToken() { return window.localStorage.getItem('avresolutions_token') || window.sessionStorage.getItem('avresolutions_token'); }

  const state = {
    token: null,
    doctor: null,
    patients: [],
    requests: [],
    activeView: 'home',
    previousView: 'home',
    detailPatientId: null
  };

  const CONTEXT_LABELS = {
    reposo: 'En reposo',
    actividad_fisica_intensa: 'Actividad física',
    actividad_cotidiana: 'Actividad cotidiana'
  };

  const POPULATION_LABELS = {
    baja: 'FC baja',
    normal: 'FC normal',
    alta: 'FC alta'
  };

  const ERROR_MESSAGES = {
    UNAUTHORIZED: 'Tu sesión expiró. Inicia sesión de nuevo.',
    ONLY_DOCTORS: 'Solo los médicos pueden hacer esto.',
    PATIENT_NOT_ASSIGNED: 'Ese paciente no está en tu lista de seguimiento.',
    INVALID_PATIENT: 'Paciente no válido.'
  };

  function translateError(code, fallback) {
    if (!code) return fallback || '';
    return ERROR_MESSAGES[code] || fallback || code;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function escapeAttribute(value) {
    return escapeHtml(value).replace(/`/g, '&#096;');
  }

  function initialsFromName(value) {
    return String(value)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || 'U';
  }

  function logout() {
    window.localStorage.removeItem('avresolutions_token');
    window.sessionStorage.removeItem('avresolutions_token');
    window.location.href = '/login.html';
  }

  async function init() {
    state.token = getToken();
    if (!state.token) {
      window.location.href = '/login.html';
      return;
    }

    try {
      const res = await fetch('/api/me', { headers: { Authorization: `Bearer ${state.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        window.location.href = '/login.html';
        return;
      }
      if (data.user.role !== 'medico') {
        window.location.href = '/';
        return;
      }
      state.doctor = data.user;
      renderDoctorProfileHeader();
      await Promise.all([loadPatients(), loadRequests()]);
      bindNav();
      bindSearch();
      bindDetailView();
      const logoutBtn = $('doctor-logout-button');
      if (logoutBtn) logoutBtn.addEventListener('click', logout);
    } catch (e) {
      showEmptyState('pending-feed', 'Error de red al cargar el panel médico.');
    }
  }

  function renderDoctorProfileHeader() {
    const user = state.doctor || {};
    $('doctor-display-name').textContent = user.name || 'Doctor';
    $('doctor-display-email').textContent = user.email || '';
    const avatar = $('doctor-avatar');
    if (avatar) {
      if (user.profile_photo) {
        avatar.innerHTML = `<img src="${escapeAttribute(user.profile_photo)}" alt="">`;
      } else {
        avatar.textContent = initialsFromName(user.name || user.email || 'Doctor');
      }
    }
  }

  async function loadPatients() {
    showEmptyState('pending-feed', 'Cargando pacientes...');
    try {
      const res = await fetch('/api/doctor/patients', { headers: { Authorization: `Bearer ${state.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showEmptyState('pending-feed', translateError(data.detail, 'No se pudieron cargar los pacientes.'));
        return;
      }
      state.patients = data.patients || [];
      renderPendingFeed();
      renderCommentsHistory();
      renderSearchResults();
    } catch (e) {
      showEmptyState('pending-feed', 'Error de red al cargar pacientes.');
    }
  }

  function showEmptyState(containerId, message) {
    const el = $(containerId);
    if (el) el.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
  }

  async function loadRequests() {
    showEmptyState('requests-list', 'Cargando solicitudes...');
    try {
      const res = await fetch('/api/requests', { headers: { Authorization: `Bearer ${state.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showEmptyState('requests-list', translateError(data.detail, 'No se pudieron cargar las solicitudes.'));
        return;
      }
      state.requests = data.requests || [];
      renderRequests();
    } catch (e) {
      showEmptyState('requests-list', 'Error de red al cargar solicitudes.');
    }
  }

  function renderRequests() {
    const pending = state.requests.filter((r) => r.status === 'pending');
    const pill = $('requests-count-pill');
    if (pill) pill.textContent = `${pending.length} nueva${pending.length === 1 ? '' : 's'}`;

    const badge = $('requests-nav-badge');
    if (badge) {
      badge.textContent = String(pending.length);
      badge.classList.toggle('auth-hidden', pending.length === 0);
    }

    const container = $('requests-list');
    if (!container) return;
    if (!state.requests.length) {
      container.innerHTML = '<div class="empty-state">No tienes solicitudes de pacientes todavía.</div>';
      return;
    }

    const sorted = [...state.requests].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    container.innerHTML = sorted.map((request) => {
      const initials = initialsFromName(request.patient_name || request.patient_email || 'Paciente');
      const date = request.created_at ? new Date(request.created_at).toLocaleString('es-ES') : '';
      const statusLabel = { pending: 'Pendiente', accepted: 'Aceptada', rejected: 'Rechazada' }[request.status] || request.status;
      const actions = request.status === 'pending'
        ? `<div class="doctor-card-actions">
            <span class="muted">${date}</span>
            <div style="display:flex;gap:8px;">
              <button class="button secondary small reject-request" type="button" data-request-id="${request.id}">Rechazar</button>
              <button class="button primary small accept-request" type="button" data-request-id="${request.id}">Aceptar</button>
            </div>
          </div>`
        : `<p class="muted">${statusLabel} · ${date}</p>`;

      return `
        <article class="doctor-patient-card" data-request-id="${request.id}">
          <header class="doctor-patient-head">
            <div class="doctor-patient-avatar"><span>${initials}</span></div>
            <div>
              <h3>${escapeHtml(request.patient_name || 'Paciente')}</h3>
              <p class="muted">${escapeHtml(request.patient_email || '')}</p>
            </div>
          </header>
          ${actions}
        </article>
      `;
    }).join('');

    container.querySelectorAll('.accept-request').forEach((button) => {
      button.addEventListener('click', () => respondRequest(button, true));
    });
    container.querySelectorAll('.reject-request').forEach((button) => {
      button.addEventListener('click', () => respondRequest(button, false));
    });
  }

  async function respondRequest(button, accept) {
    const requestId = button.dataset.requestId;
    if (!state.token || !requestId) return;
    const card = button.closest('.doctor-patient-card');
    card?.querySelectorAll('button').forEach((b) => { b.disabled = true; });

    try {
      const res = await fetch(`/api/requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
        body: JSON.stringify({ accept })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        card?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        return;
      }
      await Promise.all([loadRequests(), loadPatients()]);
    } catch (e) {
      card?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  }

  function bindNav() {
    document.querySelectorAll('.doctor-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.nav));
    });
  }

  function switchView(view) {
    if (state.activeView !== 'patient-detail' && state.activeView !== view) {
      state.previousView = state.activeView;
    }
    state.activeView = view;
    document.querySelectorAll('.doctor-view').forEach((section) => {
      section.classList.toggle('auth-hidden', section.dataset.view !== view);
    });
    document.querySelectorAll('.doctor-nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === view);
    });
    if (view === 'search') {
      const input = $('patient-search-input');
      if (input) input.focus();
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }

  function bindSearch() {
    const input = $('patient-search-input');
    if (!input) return;
    input.addEventListener('input', () => renderSearchResults());
  }

  function renderPendingFeed() {
    const pending = state.patients.filter((p) => Number(p.study_count || 0) > 0 && !p.doctor_comment);
    const pill = $('pending-count-pill');
    if (pill) pill.textContent = `${pending.length} pendiente${pending.length === 1 ? '' : 's'}`;

    const container = $('pending-feed');
    if (!container) return;
    if (!pending.length) {
      container.innerHTML = '<div class="empty-state">No hay estudios pendientes de comentario. ¡Al día!</div>';
      return;
    }
    container.innerHTML = pending.map((p) => renderPatientCard(p, { pendingBadge: true })).join('');
    bindCardActions(container);
  }

  function renderSearchResults() {
    const container = $('search-results');
    if (!container) return;
    const query = ($('patient-search-input')?.value || '').trim().toLowerCase();

    if (!query) {
      container.innerHTML = '<div class="empty-state">Escribe un nombre para buscar entre tus pacientes.</div>';
      return;
    }

    const matches = state.patients.filter((p) => (p.name || '').toLowerCase().includes(query));
    if (!matches.length) {
      container.innerHTML = '<div class="empty-state">No se encontraron pacientes con ese nombre.</div>';
      return;
    }
    container.innerHTML = matches.map((p) => renderPatientCard(p, { pendingBadge: false })).join('');
    bindCardActions(container);
  }

  function renderCommentsHistory() {
    const commented = state.patients
      .filter((p) => p.doctor_comment)
      .sort((a, b) => new Date(b.comment_updated_at || 0) - new Date(a.comment_updated_at || 0));

    const container = $('comments-history');
    if (!container) return;
    if (!commented.length) {
      container.innerHTML = '<div class="empty-state">Aún no has registrado comentarios en pacientes.</div>';
      return;
    }

    container.innerHTML = commented.map((p) => {
      const initials = initialsFromName(p.name || p.email || 'Paciente');
      const avatar = p.profile_photo
        ? `<img src="${escapeAttribute(p.profile_photo)}" alt="">`
        : `<span>${initials}</span>`;
      const date = p.comment_updated_at ? new Date(p.comment_updated_at).toLocaleString('es-ES') : '';
      return `
        <article class="doctor-patient-card">
          <header class="doctor-patient-head is-clickable" data-patient-id="${p.id}">
            <div class="doctor-patient-avatar">${avatar}</div>
            <div>
              <h3>${escapeHtml(p.name || 'Paciente')}</h3>
              <p class="muted">${date}</p>
            </div>
          </header>
          <p class="doctor-health-line">${escapeHtml(p.doctor_comment)}</p>
        </article>
      `;
    }).join('');

    container.querySelectorAll('.doctor-patient-head.is-clickable').forEach((head) => {
      head.addEventListener('click', () => openPatientDetail(head.dataset.patientId));
    });
  }

  function renderPatientCard(patient, opts) {
    const initials = initialsFromName(patient.name || patient.email || 'Paciente');
    const avatar = patient.profile_photo
      ? `<img src="${escapeAttribute(patient.profile_photo)}" alt="">`
      : `<span>${initials}</span>`;
    const email = patient.email || '';
    const healthSummary = [
      patient.age ? `${patient.age} años` : '',
      patient.sex || '',
      patient.height_cm ? `${patient.height_cm} cm` : '',
      patient.weight_kg ? `${patient.weight_kg} kg` : ''
    ].filter(Boolean).join(' · ') || 'Sin información personal agregada.';
    const notes = [
      patient.health_conditions ? `<p><strong>Condiciones:</strong> ${escapeHtml(patient.health_conditions)}</p>` : '',
      patient.medications ? `<p><strong>Medicamentos:</strong> ${escapeHtml(patient.medications)}</p>` : '',
      patient.health_notes ? `<p><strong>Notas:</strong> ${escapeHtml(patient.health_notes)}</p>` : ''
    ].filter(Boolean).join('') || '<p class="muted">Sin notas de salud registradas.</p>';
    const lastBpm = patient.last_bpm ? `${patient.last_bpm} bpm` : '--';
    const avgBpm = patient.avg_bpm ? `${patient.avg_bpm} bpm` : '--';
    const contactHref = email
      ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('Seguimiento AVResolutions')}`
      : '#';
    const pendingBadge = opts && opts.pendingBadge
      ? '<span class="pending-badge">Sin comentario</span>'
      : '';

    return `
      <article class="doctor-patient-card" data-patient-id="${patient.id}">
        <header class="doctor-patient-head is-clickable">
          <div class="doctor-patient-avatar">${avatar}</div>
          <div>
            <h3>${escapeHtml(patient.name || 'Paciente')} ${pendingBadge}</h3>
            <p class="muted">${escapeHtml(email || 'Sin correo registrado')}</p>
          </div>
          <a class="button secondary small doctor-contact-link ${email ? '' : 'disabled'}" href="${contactHref}">Correo</a>
        </header>

        <div class="doctor-patient-metrics">
          <div><span>Última FC</span><strong>${lastBpm}</strong></div>
          <div><span>Promedio</span><strong>${avgBpm}</strong></div>
          <div><span>Mediciones</span><strong>${patient.study_count || 0}</strong></div>
        </div>

        <p class="doctor-health-line">${escapeHtml(healthSummary)}</p>
        <div class="doctor-health-notes">${notes}</div>

        <label class="form-field doctor-comment-field">
          <span>Comentario del médico</span>
          <textarea class="form-input textarea-input doctor-comment-input" rows="3" placeholder="Escribe un comentario para este paciente...">${escapeHtml(patient.doctor_comment || '')}</textarea>
        </label>
        <div class="doctor-card-actions">
          <span class="muted doctor-comment-status"></span>
          <button class="button primary small save-doctor-comment" type="button">Guardar comentario</button>
        </div>
      </article>
    `;
  }

  function bindCardActions(container) {
    container.querySelectorAll('.save-doctor-comment').forEach((button) => {
      button.addEventListener('click', () => saveDoctorComment(button));
    });
    container.querySelectorAll('.doctor-patient-head.is-clickable').forEach((head) => {
      head.addEventListener('click', (event) => {
        if (event.target.closest('.doctor-contact-link')) return;
        const patientId = head.closest('[data-patient-id]')?.dataset.patientId;
        if (patientId) openPatientDetail(patientId);
      });
    });
  }

  async function persistComment(patientId, commentText) {
    const res = await fetch(`/api/doctor/patients/${patientId}/comment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.token}` },
      body: JSON.stringify({ comment: commentText })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(translateError(data.detail, 'No se pudo guardar.'));

    const patient = state.patients.find((p) => String(p.id) === String(patientId));
    if (patient) {
      patient.doctor_comment = data.comment?.comment || commentText;
      patient.comment_updated_at = data.comment?.updated_at || new Date().toISOString();
    }

    renderPendingFeed();
    renderCommentsHistory();
    if (state.activeView === 'search') renderSearchResults();
    return patient;
  }

  async function saveDoctorComment(button) {
    const card = button.closest('.doctor-patient-card');
    const patientId = card?.dataset.patientId;
    const textarea = card?.querySelector('.doctor-comment-input');
    const status = card?.querySelector('.doctor-comment-status');
    if (!state.token || !patientId || !textarea) return;

    button.disabled = true;
    if (status) status.textContent = 'Guardando...';
    try {
      await persistComment(patientId, textarea.value.trim());
      if (status) status.textContent = 'Comentario guardado.';
    } catch (e) {
      if (status) status.textContent = e.message || 'Error de red.';
    } finally {
      button.disabled = false;
    }
  }

  function bindDetailView() {
    const backBtn = $('back-to-list-button');
    if (backBtn) backBtn.addEventListener('click', () => switchView(state.previousView || 'home'));
    const saveBtn = $('detail-save-comment');
    if (saveBtn) saveBtn.addEventListener('click', () => saveDetailComment());
  }

  async function saveDetailComment() {
    const patientId = state.detailPatientId;
    const textarea = $('detail-comment-input');
    const status = $('detail-comment-status');
    const button = $('detail-save-comment');
    if (!state.token || !patientId || !textarea) return;

    button.disabled = true;
    if (status) status.textContent = 'Guardando...';
    try {
      await persistComment(patientId, textarea.value.trim());
      if (status) status.textContent = 'Comentario guardado.';
    } catch (e) {
      if (status) status.textContent = e.message || 'Error de red.';
    } finally {
      button.disabled = false;
    }
  }

  function openPatientDetail(patientId) {
    const patient = state.patients.find((p) => String(p.id) === String(patientId));
    if (!patient) return;
    state.detailPatientId = String(patientId);

    const initials = initialsFromName(patient.name || patient.email || 'Paciente');
    const avatarEl = $('detail-patient-avatar');
    if (avatarEl) {
      if (patient.profile_photo) {
        avatarEl.innerHTML = `<img src="${escapeAttribute(patient.profile_photo)}" alt="">`;
      } else {
        avatarEl.textContent = initials;
      }
    }
    const nameEl = $('detail-patient-name');
    if (nameEl) nameEl.textContent = patient.name || 'Paciente';
    const emailEl = $('detail-patient-email');
    if (emailEl) emailEl.textContent = patient.email || 'Sin correo registrado';

    const lastBpm = patient.last_bpm ? `${patient.last_bpm} bpm` : '--';
    const avgBpm = patient.avg_bpm ? `${patient.avg_bpm} bpm` : '--';
    const metrics = $('detail-patient-metrics');
    if (metrics) {
      metrics.innerHTML = `
        <div><span>Última FC</span><strong>${lastBpm}</strong></div>
        <div><span>Promedio</span><strong>${avgBpm}</strong></div>
        <div><span>Mediciones</span><strong>${patient.study_count || 0}</strong></div>
      `;
    }

    const healthSummary = [
      patient.age ? `${patient.age} años` : '',
      patient.sex || '',
      patient.height_cm ? `${patient.height_cm} cm` : '',
      patient.weight_kg ? `${patient.weight_kg} kg` : ''
    ].filter(Boolean).join(' · ') || 'Sin información personal agregada.';
    const summaryEl = $('detail-patient-summary');
    if (summaryEl) summaryEl.textContent = healthSummary;

    const notes = [
      patient.health_conditions ? `<p><strong>Condiciones:</strong> ${escapeHtml(patient.health_conditions)}</p>` : '',
      patient.medications ? `<p><strong>Medicamentos:</strong> ${escapeHtml(patient.medications)}</p>` : '',
      patient.health_notes ? `<p><strong>Notas:</strong> ${escapeHtml(patient.health_notes)}</p>` : ''
    ].filter(Boolean).join('') || '<p class="muted">Sin notas de salud registradas.</p>';
    const notesEl = $('detail-patient-notes');
    if (notesEl) notesEl.innerHTML = notes;

    const commentInput = $('detail-comment-input');
    if (commentInput) commentInput.value = patient.doctor_comment || '';
    const status = $('detail-comment-status');
    if (status) status.textContent = '';

    switchView('patient-detail');
    loadPatientStudies(patientId);
    loadPatientPatterns(patientId);
  }

  async function loadPatientStudies(patientId) {
    const list = $('detail-studies-list');
    const countPill = $('detail-studies-count');
    if (list) list.innerHTML = '<div class="empty-state">Cargando mediciones...</div>';
    try {
      const res = await fetch(`/api/doctor/patients/${patientId}/studies`, { headers: { Authorization: `Bearer ${state.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (list) list.innerHTML = `<div class="empty-state">${escapeHtml(translateError(data.detail, 'No se pudieron cargar las mediciones.'))}</div>`;
        return;
      }
      const studies = data.studies || [];
      if (countPill) countPill.textContent = `${studies.length} medición${studies.length === 1 ? '' : 'es'}`;
      renderPatientStudies(studies);
    } catch (e) {
      if (list) list.innerHTML = '<div class="empty-state">Error de red al cargar mediciones.</div>';
    }
  }

  function renderPatientStudies(studies) {
    const list = $('detail-studies-list');
    if (!list) return;
    if (!studies.length) {
      list.innerHTML = '<div class="empty-state">Este paciente todavía no tiene mediciones.</div>';
      return;
    }

    const sorted = [...studies].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    list.innerHTML = sorted.map((s) => {
      const date = s.created_at ? new Date(s.created_at).toLocaleString('es-ES') : '';
      const contextLabel = CONTEXT_LABELS[s.context] || '';
      const populationLabel = POPULATION_LABELS[s.population_comparison] || '';
      return `
        <article class="post">
          <header class="post-head">
            <div class="post-avatar">❤</div>
            <div class="post-meta">
              <span class="muted">${date}</span>
              ${contextLabel ? `<span class="context-tag">${contextLabel}</span>` : ''}
              ${populationLabel ? `<span class="population-tag" data-level="${escapeAttribute(s.population_comparison)}">${populationLabel}</span>` : ''}
            </div>
            <div class="post-bpm">${s.bpm} bpm</div>
          </header>
        </article>
      `;
    }).join('');
  }

  async function loadPatientPatterns(patientId) {
    const panel = $('detail-patterns-panel');
    if (panel) panel.innerHTML = '<div class="empty-state">Cargando patrones...</div>';
    try {
      const res = await fetch(`/api/doctor/patients/${patientId}/patterns`, { headers: { Authorization: `Bearer ${state.token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (panel) panel.innerHTML = `<div class="empty-state">${escapeHtml(translateError(data.detail, 'No se pudieron cargar los patrones.'))}</div>`;
        return;
      }
      renderPatterns(panel, data.comparacion_personal);
    } catch (e) {
      if (panel) panel.innerHTML = '<div class="empty-state">Error de red al cargar patrones.</div>';
    }
  }

  function renderPatterns(panel, comparacion) {
    if (!panel) return;
    if (!comparacion || typeof comparacion === 'string') {
      panel.innerHTML = `<div class="empty-state">${escapeHtml(comparacion || 'Sin datos suficientes para detectar patrones.')}</div>`;
      return;
    }

    const patronActual = comparacion.patron_actual;
    const resumen = comparacion.resumen_patrones || {};
    const clusterIds = Object.keys(resumen);
    if (!clusterIds.length) {
      panel.innerHTML = '<div class="empty-state">Sin datos suficientes para detectar patrones.</div>';
      return;
    }

    panel.innerHTML = clusterIds.map((id) => {
      const c = resumen[id] || {};
      const isCurrent = Number(id) === Number(patronActual);
      const parts = [
        c.bpm != null ? `${c.bpm} bpm` : null,
        c.stress_combined != null ? `estrés ${c.stress_combined}/5` : null,
        c.sleep_hours != null ? `${c.sleep_hours} h sueño` : null
      ].filter(Boolean).join(' · ');
      return `
        <article class="pattern-cluster${isCurrent ? ' is-current' : ''}">
          <header>
            <strong>Perfil ${Number(id) + 1}</strong>
            ${isCurrent ? '<span class="pattern-current-badge">Patrón actual</span>' : ''}
          </header>
          <p class="muted">${escapeHtml(parts || 'Sin promedio disponible')}</p>
          <p class="muted">${c.n_mediciones || 0} mediciones</p>
          ${c.comentario ? `<p class="pattern-comment">${escapeHtml(c.comentario)}</p>` : ''}
        </article>
      `;
    }).join('');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
