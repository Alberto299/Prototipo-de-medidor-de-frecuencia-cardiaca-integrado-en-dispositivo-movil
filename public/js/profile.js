(function(){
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
    EMAIL_DUPLICADO: 'Ese correo ya está registrado con otra cuenta.',
    NOMBRE_INVALIDO: 'El nombre debe tener al menos 2 caracteres.',
    ROL_INVALIDO: 'El rol seleccionado no es válido.',
    CODIGO_INVALIDO: 'El código de acceso no es correcto.',
    IMAGE_DATA_REQUIRED: 'Selecciona una imagen para subir.',
    INVALID_IMAGE: 'El archivo no es una imagen válida (usa PNG, JPG, GIF o WEBP).',
    ONLY_PATIENTS: 'Solo los pacientes pueden hacer esto.',
    ONLY_DOCTORS: 'Solo los médicos pueden hacer esto.',
    DOCTOR_NOT_FOUND: 'No encontramos ese médico.',
    PATIENT_NOT_ASSIGNED: 'Ese paciente no está en tu lista de seguimiento.',
    REQUEST_NOT_FOUND: 'No encontramos esa solicitud.'
  };

  function translateError(code, fallback){
    if(!code) return fallback || '';
    return ERROR_MESSAGES[code] || fallback || code;
  }

  function $(id){ return document.getElementById(id); }
  function getToken(){ return window.localStorage.getItem('avresolutions_token') || window.sessionStorage.getItem('avresolutions_token'); }
  function setFieldError(id,msg){ const el=$(id+'-error'); if(!el) return; el.textContent=msg||''; el.style.display=msg?'block':'none'; }
  function clearFieldErrors(){ document.querySelectorAll('.field-error').forEach(e=>{ e.textContent=''; e.style.display='none'; }); }
  function showError(msg){ const el=$('profile-error'); if(!el) return; el.textContent=msg; el.style.display=msg?'block':'none'; }
  function showSuccess(msg){ const el=$('profile-success'); if(!el) return; el.textContent=msg; el.style.display=msg?'block':'none'; }

  async function loadProfile(){
    const token = getToken();
    if(!token) { showError('Debes iniciar sesión.'); return; }
    try{
      const res = await fetch('/api/me',{ headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if(!res.ok) return showError(translateError(data.detail, 'No se pudo cargar el perfil.'));
      if(data.user?.role === 'medico'){ window.location.href = '/doctor.html'; return; }
      // populate header
      $('profile-display-name').textContent = data.user?.name || 'Usuario';
      $('profile-display-email').textContent = data.user?.email || '';
      renderProfileForm(data.user || {});
      renderHealthOverview(data.user || {});
      setupDoctorView(token, data.user || {});
      setupPatientConnect(token, data.user || {});
      // set summary placeholders then load studies
      loadStudies(token, data.user);
      if (data.user?.role === 'paciente') loadPatterns(token);
    }catch(e){ showError('Error de red.'); }
  }

  async function loadPatterns(token){
    const panel = $('patterns-summary-content');
    if(!panel) return;
    try{
      const res = await fetch('/api/me/patterns', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        panel.innerHTML = `<div class="empty-state">${escapeHtml(translateError(data.detail, 'No se pudieron cargar los patrones.'))}</div>`;
        return;
      }
      renderPatterns(panel, data.comparacion_personal);
    }catch(e){
      panel.innerHTML = '<div class="empty-state">Error de red al cargar patrones.</div>';
    }
  }

  function renderPatterns(panel, comparacion){
    if(!panel) return;
    if(!comparacion || typeof comparacion === 'string'){
      panel.innerHTML = `<div class="empty-state">${escapeHtml(comparacion || 'Sin datos suficientes para detectar patrones.')}</div>`;
      return;
    }

    const patronActual = comparacion.patron_actual;
    const resumen = comparacion.resumen_patrones || {};
    const clusterIds = Object.keys(resumen);
    if(!clusterIds.length){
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

  function setValue(id, value){
    const el = $(id);
    if(el) el.value = value ?? '';
  }

  function renderProfileForm(user){
    setValue('profile-name', user.name);
    setValue('profile-email', user.email);
    setValue('profile-age', user.age);
    setValue('profile-sex', user.sex);
    setValue('profile-height', user.height_cm);
    setValue('profile-weight', user.weight_kg);
    setValue('profile-activity-days', user.activity_days_per_week);
    setValue('profile-activity-minutes', user.activity_minutes_per_week);
    setValue('profile-health-conditions', user.health_conditions);
    setValue('profile-medications', user.medications);
    setValue('profile-health-notes', user.health_notes);

    const avatar = $('profile-avatar');
    const preview = $('profile-photo-preview');
    if(user.profile_photo){
      if(avatar) avatar.innerHTML = `<img src="${user.profile_photo}" alt="">`;
      if(preview){
        preview.src = user.profile_photo;
        preview.style.display = 'block';
      }
    } else if(avatar) {
      avatar.textContent = initialsFromName(user.name || user.email || 'Usuario');
    }
  }

  function renderHealthOverview(user){
    const age = user.age ? `${user.age} años` : '--';
    const height = user.height_cm ? `${user.height_cm} cm` : '--';
    const weight = user.weight_kg ? `${user.weight_kg} kg` : '--';
    const activity = user.activity_days_per_week || user.activity_minutes_per_week
      ? `${user.activity_days_per_week || 0} días / ${user.activity_minutes_per_week || 0} min`
      : '--';

    if($('overview-age')) $('overview-age').textContent = age;
    if($('overview-height')) $('overview-height').textContent = height;
    if($('overview-weight')) $('overview-weight').textContent = weight;
    if($('overview-activity')) $('overview-activity').textContent = activity;

    const noteParts = [
      user.health_conditions ? `Condiciones: ${user.health_conditions}` : '',
      user.medications ? `Medicamentos: ${user.medications}` : '',
      user.health_notes ? `Notas: ${user.health_notes}` : ''
    ].filter(Boolean);

    const note = $('overview-health-note');
    if(note){
      note.textContent = noteParts.length
        ? noteParts.join(' · ')
        : 'Agrega información personal para mejorar el análisis de tus mediciones.';
    }
  }

  function showEditor(show){
    const overview = $('profile-overview');
    const editor = $('profile-editor-view');
    const summary = document.querySelector('.profile-summary');
    const feed = $('studies-feed');
    const editButton = $('edit-profile-button');
    const doctorPanel = $('doctor-patients-panel');
    const connectPanel = $('connect-doctor-panel');

    if(overview) overview.classList.toggle('auth-hidden', show);
    if(editor) editor.classList.toggle('auth-hidden', !show);
    if(summary) summary.classList.toggle('auth-hidden', show);
    if(feed) feed.classList.toggle('auth-hidden', show);
    if(doctorPanel) doctorPanel.classList.toggle('auth-hidden', show || doctorPanel.dataset.enabled !== 'true');
    if(connectPanel) connectPanel.classList.toggle('auth-hidden', show || connectPanel.dataset.enabled !== 'true');
    if(editButton) editButton.classList.toggle('auth-hidden', show);
  }

  function setupDoctorView(token, user){
    const panel = $('doctor-patients-panel');
    if(!panel) return;
    const isDoctor = user.role === 'medico';
    panel.dataset.enabled = isDoctor ? 'true' : 'false';
    panel.classList.toggle('auth-hidden', !isDoctor);
    if(isDoctor) loadDoctorPatients(token);
  }

  async function loadDoctorPatients(token){
    const list = $('doctor-patient-list');
    if(!list) return;
    list.innerHTML = '<div class="empty-state">Cargando pacientes...</div>';
    try{
      const res = await fetch('/api/doctor/patients', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        list.innerHTML = `<div class="empty-state">${escapeHtml(translateError(data.detail, 'No se pudieron cargar los pacientes.'))}</div>`;
        return;
      }
      renderDoctorPatients(data.patients || []);
    }catch(e){
      list.innerHTML = '<div class="empty-state">Error de red al cargar pacientes.</div>';
    }
  }

  function renderDoctorPatients(patients){
    const list = $('doctor-patient-list');
    if(!list) return;
    if(!patients.length){
      list.innerHTML = '<div class="empty-state">Aún no tienes pacientes asignados.</div>';
      return;
    }

    list.innerHTML = patients.map((patient) => {
      const initials = initialsFromName(patient.name || patient.email || 'Paciente');
      const avatar = patient.profile_photo
        ? `<img src="${escapeAttribute(patient.profile_photo)}" alt="">`
        : `<span>${initials}</span>`;
      const email = patient.email || '';
      const healthSummary = [
        patient.age ? `${patient.age} años` : '',
        patient.sex || '',
        patient.height_cm ? `${patient.height_cm} cm` : '',
        patient.weight_kg ? `${patient.weight_kg} kg` : '',
        patient.activity_days_per_week || patient.activity_minutes_per_week
          ? `${patient.activity_days_per_week || 0} días / ${patient.activity_minutes_per_week || 0} min actividad`
          : ''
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

      return `
        <article class="doctor-patient-card" data-patient-id="${patient.id}">
          <header class="doctor-patient-head">
            <div class="doctor-patient-avatar">${avatar}</div>
            <div>
              <h3>${escapeHtml(patient.name || 'Paciente')}</h3>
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
    }).join('');

    list.querySelectorAll('.save-doctor-comment').forEach((button) => {
      button.addEventListener('click', () => saveDoctorComment(button));
    });
  }

  async function saveDoctorComment(button){
    const token = getToken();
    const card = button.closest('.doctor-patient-card');
    const patientId = card?.dataset.patientId;
    const textarea = card?.querySelector('.doctor-comment-input');
    const status = card?.querySelector('.doctor-comment-status');
    if(!token || !patientId || !textarea) return;

    button.disabled = true;
    if(status) status.textContent = 'Guardando...';
    try{
      const res = await fetch(`/api/doctor/patients/${patientId}/comment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ comment: textarea.value.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        if(status) status.textContent = translateError(data.detail, 'No se pudo guardar.');
        return;
      }
      if(status) status.textContent = 'Comentario guardado.';
    }catch(e){
      if(status) status.textContent = 'Error de red.';
    }finally{
      button.disabled = false;
    }
  }

  const patientConnect = { doctors: [], requests: [], token: null };

  function setupPatientConnect(token, user){
    const panel = $('connect-doctor-panel');
    if(!panel) return;
    const isPatient = user.role === 'paciente';
    panel.dataset.enabled = isPatient ? 'true' : 'false';
    panel.classList.toggle('auth-hidden', !isPatient);
    if(!isPatient) return;

    patientConnect.token = token;

    const searchInput = $('doctor-search-input');
    if(searchInput && !searchInput.dataset.bound){
      searchInput.dataset.bound = 'true';
      searchInput.addEventListener('input', renderDoctorResults);
    }

    loadDoctorsAndRequests(token);
  }

  function showRequestMessage(msg, isError){
    const el = $('request-message');
    if(!el) return;
    el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
    el.classList.toggle('success-message', !isError && !!msg);
  }

  async function loadDoctorsAndRequests(token){
    const resultsEl = $('doctor-search-results');
    if(resultsEl) resultsEl.innerHTML = '<div class="empty-state">Cargando médicos...</div>';
    try{
      const [doctorsRes, requestsRes] = await Promise.all([
        fetch('/api/doctors', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/requests', { headers: { Authorization: `Bearer ${token}` } })
      ]);
      const doctorsData = await doctorsRes.json().catch(() => ({}));
      const requestsData = await requestsRes.json().catch(() => ({}));
      if(!doctorsRes.ok){
        if(resultsEl) resultsEl.innerHTML = `<div class="empty-state">${escapeHtml(doctorsData.detail || 'No se pudieron cargar los médicos.')}</div>`;
      } else {
        patientConnect.doctors = doctorsData.doctors || [];
      }
      patientConnect.requests = requestsRes.ok ? (requestsData.requests || []) : [];
      renderDoctorResults();
      renderMyRequests(patientConnect.requests);
    }catch(e){
      if(resultsEl) resultsEl.innerHTML = '<div class="empty-state">Error de red al cargar médicos.</div>';
    }
  }

  function renderDoctorResults(){
    const container = $('doctor-search-results');
    if(!container) return;
    const query = ($('doctor-search-input')?.value || '').trim().toLowerCase();
    const matches = query
      ? patientConnect.doctors.filter(d => (d.name || '').toLowerCase().includes(query))
      : patientConnect.doctors;

    if(!patientConnect.doctors.length){
      container.innerHTML = '<div class="empty-state">Todavía no hay médicos registrados.</div>';
      return;
    }
    if(!matches.length){
      container.innerHTML = '<div class="empty-state">No encontramos médicos con ese nombre.</div>';
      return;
    }

    container.innerHTML = matches.map((doctor) => {
      const existing = patientConnect.requests.find(r => String(r.doctor_id) === String(doctor.id));
      let actionHtml;
      if(existing?.status === 'accepted'){
        actionHtml = '<span class="request-status accepted">Conectado</span>';
      } else if(existing?.status === 'pending'){
        actionHtml = '<span class="request-status pending">Pendiente</span>';
      } else {
        actionHtml = `<button class="button primary small send-request-to-doctor" type="button" data-doctor-id="${doctor.id}">Enviar solicitud</button>`;
      }
      return `
        <div class="doctor-search-card">
          <div class="doctor-search-card-info">
            <strong>Dr. ${escapeHtml(doctor.name || 'Médico')}</strong>
            <p class="muted">${escapeHtml(doctor.email || '')}</p>
          </div>
          ${actionHtml}
        </div>
      `;
    }).join('');

    container.querySelectorAll('.send-request-to-doctor').forEach((button) => {
      button.addEventListener('click', () => sendDoctorRequest(button));
    });
  }

  async function sendDoctorRequest(button){
    showRequestMessage('');
    const token = patientConnect.token;
    const doctorId = button.dataset.doctorId;
    if(!token || !doctorId) return;

    button.disabled = true;
    try{
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ doctor_id: doctorId })
      });
      const data = await res.json().catch(() => ({}));
      if(!res.ok){
        showRequestMessage(translateError(data.detail, 'No se pudo enviar la solicitud.'), true);
        button.disabled = false;
        return;
      }
      showRequestMessage('Solicitud enviada. Tu médico debe aceptarla para ver tus mediciones.', false);
      loadDoctorsAndRequests(token);
    }catch(e){
      showRequestMessage('Error de red. Intenta de nuevo.', true);
      button.disabled = false;
    }
  }

  function renderMyRequests(requests){
    const list = $('my-requests-list');
    if(!list) return;
    if(!requests.length){ list.innerHTML = ''; return; }

    const labels = { pending: 'Pendiente', accepted: 'Aceptada', rejected: 'Rechazada' };
    list.innerHTML = requests.map((r) => {
      const date = r.created_at ? new Date(r.created_at).toLocaleDateString('es-ES') : '';
      return `
        <div class="my-request-card">
          <div>
            <strong>Dr. ${escapeHtml(r.doctor_name || 'Médico')}</strong>
            <p class="muted">${escapeHtml(r.doctor_email || '')} · ${date}</p>
          </div>
          <span class="request-status ${escapeAttribute(r.status)}">${labels[r.status] || r.status}</span>
        </div>
      `;
    }).join('');
  }

  function escapeHtml(value){
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function escapeAttribute(value){
    return escapeHtml(value).replace(/`/g, '&#096;');
  }

  function initialsFromName(value){
    return String(value)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(part => part.charAt(0).toUpperCase())
      .join('') || 'U';
  }

  async function loadStudies(token, user) {
    try {
      const res = await fetch('/api/studies', { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showError(translateError(data.detail, 'No se pudo cargar las mediciones.'));
      let studies = data.studies || [];
      // attempt to filter studies for current user
      const uid = user?.id || user?.user_id || null;
      const email = user?.email || null;
      if (uid) {
        studies = studies.filter(s => (s.user_id && String(s.user_id) === String(uid)) || (s.patient_id && String(s.patient_id) === String(uid)) );
      } else if (email) {
        studies = studies.filter(s => (s.patient_email && String(s.patient_email).toLowerCase() === String(email).toLowerCase()) || (s.user_email && String(s.user_email).toLowerCase() === String(email).toLowerCase()));
      }

      renderPosts(studies);
      // update summary
      const count = studies.length;
      const avg = studies.reduce((acc,s)=>acc + (Number(s.bpm)||0),0) / Math.max(1,count);
      const last = studies[0] ? studies[0].bpm : '--';
      $('summary-count').textContent = String(count);
      $('summary-avg-bpm').textContent = count ? Math.round(avg) : '--';
      $('summary-last-bpm').textContent = last || '--';
    } catch (e) {
        showError('Error cargando mediciones. Mostrando datos de ejemplo.');
        renderSamplePosts();
    }
  }

    function renderSamplePosts() {
      const sample = [
        { created_at: new Date().toISOString(), bpm: 72, patient_name: 'Tú', note: JSON.stringify({ senal_debug: Array.from({length:60}, ()=>80 + Math.floor(Math.random()*8 -4)) }) },
        { created_at: new Date(Date.now()-3600*1000).toISOString(), bpm: 88, patient_name: 'Tú', note: JSON.stringify({ senal_debug: Array.from({length:60}, ()=>80 + Math.floor(Math.random()*12 -6)) }) },
        { created_at: new Date(Date.now()-7200*1000).toISOString(), bpm: 64, patient_name: 'Tú', note: 'Lectura breve: reposo' }
      ];
      renderPosts(sample);
      $('summary-count').textContent = '3';
      $('summary-avg-bpm').textContent = Math.round((72+88+64)/3);
      $('summary-last-bpm').textContent = sample[0].bpm;
    }

  function renderPosts(studies) {
    const feed = $('studies-feed'); if (!feed) return;
    if (!studies.length) {
      feed.innerHTML = '<div class="empty-state">Aún no hay mediciones. Realiza una para que aparezca aquí.</div>';
      return;
    }

    feed.innerHTML = studies.map((s)=>{
      const date = new Date(s.created_at || s.timestamp || Date.now()).toLocaleString('es-ES');
      const note = s.note || '';
      const bpm = s.bpm || '--';
      const hasSignal = (()=>{ try{ const obj = s.note ? JSON.parse(s.note) : null; return obj && Array.isArray(obj.senal_debug) && obj.senal_debug.length; }catch(e){return false;} })();
      const signalDataAttr = hasSignal ? `data-note='${encodeURIComponent(s.note)}'` : '';

      const contextLabel = CONTEXT_LABELS[s.context] || '';
      const populationLabel = POPULATION_LABELS[s.population_comparison] || '';

      return `
        <article class="post">
          <header class="post-head">
            <div class="post-avatar">👤</div>
            <div class="post-meta"><strong>${escapeHtml(s.patient_name || s.user_name || 'Paciente')}</strong><span class="muted"> · ${date}</span>${contextLabel ? `<span class="context-tag">${contextLabel}</span>` : ''}${populationLabel ? `<span class="population-tag" data-level="${escapeAttribute(s.population_comparison)}">${populationLabel}</span>` : ''}</div>
            <div class="post-bpm">${bpm} bpm</div>
          </header>
          <div class="post-body">
            ${hasSignal ? `<canvas class="post-signal" ${signalDataAttr} width="600" height="120"></canvas>` : `<div class="post-note">${note ? escapeHtml(note) : '<span class="muted">Sin nota</span>'}</div>`}
          </div>
          <footer class="post-actions">
            <span class="muted">Ver detalles</span>
          </footer>
        </article>
      `;
    }).join('');

    // draw mini signals
    feed.querySelectorAll('canvas.post-signal').forEach((canvas)=>{
      try{
        const note = decodeURIComponent(canvas.dataset.note || '');
        const obj = note ? JSON.parse(note) : null;
        const signal = obj?.senal_debug || [];
        if (Array.isArray(signal) && signal.length) {
          if (typeof drawSignalOnCanvas === 'function') {
            drawSignalOnCanvas(canvas, signal, { stroke: '#1d4ed8', fill: 'rgba(29,78,216,0.06)', label: '' });
          } else {
            // simple fallback: plot basic line
            const ctx = canvas.getContext('2d'); ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.strokeStyle = '#1d4ed8'; ctx.beginPath();
            const max = Math.max(...signal); const min = Math.min(...signal);
            signal.forEach((v,i)=>{ const x = i*(canvas.width/signal.length); const y = canvas.height - ((v-min)/(max-min||1))*canvas.height; if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); });
            ctx.stroke();
          }
        }
      }catch(e){ }
    });
  }

  async function uploadProfilePhoto(file, token){
    const reader = new FileReader();
    const dataUrl = await new Promise((resolve,reject)=>{ reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(file); });
    const [meta, encoded] = dataUrl.split(',');
    const mimeMatch = meta.match(/data:(image\/[^;]+);base64/);
    if(!mimeMatch) throw new Error('INVALID_IMAGE');
    const res = await fetch('/api/me/photo',{ method:'POST', headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ filename: file.name, image_data: encoded }) });
    const data = await res.json(); if(!res.ok) throw new Error(data.detail||'UPLOAD_ERROR');
    return data.user?.profile_photo || null;
  }

  async function saveProfile(){
    clearFieldErrors(); showError(''); showSuccess('');
    const token = getToken(); if(!token) return showError('Debes iniciar sesión.');
    const name = $('profile-name').value.trim(); const email = $('profile-email').value.trim(); const password = $('profile-password').value.trim();
    const age = $('profile-age').value.trim(); const height = $('profile-height').value.trim(); const weight = $('profile-weight').value.trim();
    const sex = $('profile-sex').value.trim();
    const activityDays = $('profile-activity-days').value.trim();
    const activityMinutes = $('profile-activity-minutes').value.trim();
    const healthConditions = $('profile-health-conditions').value.trim();
    const medications = $('profile-medications').value.trim();
    const healthNotes = $('profile-health-notes').value.trim();
    if(!name){ setFieldError('profile-name','Nombre es obligatorio.'); return; }
    if(!email){ setFieldError('profile-email','Correo es obligatorio.'); return; }
    if(password && password.length < 8){ setFieldError('profile-password','La contraseña debe tener al menos 8 caracteres.'); return; }
    if(activityDays && (Number(activityDays) < 0 || Number(activityDays) > 7)){ showError('Los días de actividad deben estar entre 0 y 7.'); return; }

    let photoUrl = null;
    const file = $('profile-photo-input')?.files?.[0];
    if(file){
      try{ photoUrl = await uploadProfilePhoto(file, token); }catch(e){ showError('No se pudo subir la foto de perfil.'); return; }
    }

    const payload = {
      name,
      email,
      age: age ? Number(age) : null,
      sex: sex || null,
      height_cm: height ? Number(height) : null,
      weight_kg: weight ? Number(weight) : null,
      activity_days_per_week: activityDays ? Number(activityDays) : null,
      activity_minutes_per_week: activityMinutes ? Number(activityMinutes) : null,
      health_conditions: healthConditions || null,
      medications: medications || null,
      health_notes: healthNotes || null
    };
    if(password) payload.password = password;
    if(photoUrl) payload.profile_photo = photoUrl;

    try{
      const res = await fetch('/api/me',{ method: 'PATCH', headers: { 'Content-Type':'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(payload) });
      const data = await res.json(); if(!res.ok) return showError(translateError(data.detail, 'No se pudo actualizar el perfil.'));
      renderProfileForm(data.user || {});
      renderHealthOverview(data.user || {});
      $('profile-display-name').textContent = data.user?.name || 'Usuario';
      $('profile-display-email').textContent = data.user?.email || '';
      showSuccess('Perfil actualizado.');
      window.setTimeout(() => showEditor(false), 650);
    }catch(e){ showError('Error de red. Intenta de nuevo.'); }
  }

  function previewSelectedPhoto(){
    const file = $('profile-photo-input')?.files?.[0];
    const preview = $('profile-photo-preview');
    if(!file || !preview) return;
    const reader = new FileReader();
    reader.onload = () => {
      preview.src = reader.result;
      preview.style.display = 'block';
    };
    reader.readAsDataURL(file);
  }

  function logout(){ window.localStorage.removeItem('avresolutions_token'); window.sessionStorage.removeItem('avresolutions_token'); window.location.href='/'; }

  document.addEventListener('DOMContentLoaded', ()=>{
    const saveBtn = $('save-profile'); if(saveBtn) saveBtn.addEventListener('click', saveProfile);
    const editBtn = $('edit-profile-button'); if(editBtn) editBtn.addEventListener('click', () => showEditor(true));
    const cancelBtn = $('cancel-profile-edit'); if(cancelBtn) cancelBtn.addEventListener('click', () => { showSuccess(''); showError(''); showEditor(false); });
    const logoutBtn = $('logout-button-profile'); if(logoutBtn) logoutBtn.addEventListener('click', logout);
    const photoInput = $('profile-photo-input'); if(photoInput) photoInput.addEventListener('change', previewSelectedPhoto);
    loadProfile();
  });
})();
