const API_URL = '/api/medir';
const FPS = 30;
const WARMUP_SECONDS = 1.5;
const MIN_CAPTURE_SECONDS = 4;
const MAX_SIGNAL_SECONDS = 20;
const LIVE_CHART_SECONDS = 5;
const ANALYSIS_INTERVAL_MS = 1000;
const REQUIRED_STABLE_INTERVALS = 10;
const REQUIRED_PEAKS = REQUIRED_STABLE_INTERVALS + 1;
// En "reposo" alargamos la captura a proposito: mas latidos capturados =
// RMSSD (HRV) mas confiable. En las demas categorias se mantiene la
// medicion corta de siempre.
const REPOSO_HRV_TARGET_SECONDS = 40;
const REPOSO_MAX_SIGNAL_SECONDS = 50;

const state = {
  stream: null,
  captureInterval: null,
  analysisTimeout: null,
  animationFrame: null,
  redValues: [],
  totalSamples: 0,
  isCapturing: false,
  isAnalyzing: false,
  lastBpm: null,
  lastDebugSignal: null,
  measurementStartMs: null,
  warmupCompletedMs: null,
  stablePeakFoundMs: null,
  studySaved: false,
  authToken: null,
  currentUser: null,
  activityContext: null,
  lastHrv: null
};

const elements = {
  button: document.getElementById('measure-button'),
  stopButton: document.getElementById('stop-button'),
  resetButton: document.getElementById('reset-button'),
  video: document.getElementById('video'),
  canvas: document.getElementById('capture-canvas'),
  liveChart: document.getElementById('live-chart'),
  placeholder: document.getElementById('placeholder'),
  preview: document.getElementById('camera-preview'),
  instructions: document.getElementById('instructions'),
  contextSelector: document.getElementById('context-selector'),
  contextError: document.getElementById('context-error'),
  reposoHint: document.getElementById('reposo-hint'),
  progressZone: document.getElementById('progress-zone'),
  progressFill: document.getElementById('progress-fill'),
  progressText: document.getElementById('progress-text'),
  peakCount: document.getElementById('peak-count'),
  flowStatus: document.getElementById('flow-status'),
  measurementPanel: document.getElementById('measurement-panel'),
  signalDots: document.getElementById('signal-dots'),
  result: document.getElementById('result'),
  bpmNumber: document.getElementById('bpm-number'),
  resultStatus: document.getElementById('result-status'),
  metrics: document.getElementById('measurement-metrics'),
  warmupTime: document.getElementById('warmup-time'),
  stableTime: document.getElementById('stable-time'),
  chart: document.getElementById('pulse-chart'),
  error: document.getElementById('error-message'),
  authPanel: document.querySelector('.auth-panel'),
  profilePrompt: document.getElementById('profile-prompt'),
  userBanner: document.getElementById('user-banner'),
  userNameDisplay: document.getElementById('user-name-display'),
  userRoleDisplay: document.getElementById('user-role-display'),
  editProfileButton: document.getElementById('edit-profile-button'),
  logoutButton: document.getElementById('logout-button'),
  nameInput: document.getElementById('name-input'),
  openLoginButton: document.getElementById('open-login-button'),
  openRegisterButton: document.getElementById('open-register-button'),
  authLoginCard: document.getElementById('auth-login-card'),
  authRegisterCard: document.getElementById('auth-register-card'),
  loginEmail: document.getElementById('login-email'),
  loginPassword: document.getElementById('login-password'),
  loginButton: document.getElementById('login-button'),
  closeLoginButton: document.getElementById('close-login-button'),
  registerName: document.getElementById('register-name'),
  registerEmail: document.getElementById('register-email'),
  registerPassword: document.getElementById('register-password'),
  registerPasswordConfirm: document.getElementById('register-password-confirm'),
  registerButton: document.getElementById('register-button'),
  closeRegisterButton: document.getElementById('close-register-button'),
  upgradeProfileButton: document.getElementById('upgrade-profile-button'),
  declineProfileButton: document.getElementById('decline-profile-button'),
  registerPrompt: document.getElementById('register-form'),
  registerPromptEmail: document.getElementById('register-prompt-email'),
  registerPromptPassword: document.getElementById('register-prompt-password'),
  registerPromptSubmit: document.getElementById('register-prompt-submit'),
  registerPromptCancel: document.getElementById('register-prompt-cancel'),
  registerPromptError: document.getElementById('register-prompt-error'),
  profileCard: document.getElementById('profile-card'),
  profileName: document.getElementById('profile-name'),
  profileEmail: document.getElementById('profile-email'),
  profilePassword: document.getElementById('profile-password'),
  profileAge: document.getElementById('profile-age'),
  profileSex: document.getElementById('profile-sex'),
  profileHeight: document.getElementById('profile-height'),
  profileWeight: document.getElementById('profile-weight'),
  profileActivityDays: document.getElementById('profile-activity-days'),
  profileActivityMinutes: document.getElementById('profile-activity-minutes'),
  profileHealthConditions: document.getElementById('profile-health-conditions'),
  profileMedications: document.getElementById('profile-medications'),
  profileHealthNotes: document.getElementById('profile-health-notes'),
  profilePhotoInput: document.getElementById('profile-photo-input'),
  profilePhotoPreview: document.getElementById('profile-photo-preview'),
  saveProfileButton: document.getElementById('save-profile-button'),
  closeProfileButton: document.getElementById('close-profile-button'),
  profileError: document.getElementById('profile-error-message'),
  requestPanel: document.getElementById('request-panel'),
  doctorEmailInput: document.getElementById('doctor-email-input'),
  sendRequestButton: document.getElementById('send-request-button'),
  requestMessage: document.getElementById('request-message'),
  doctorRequestsCard: document.getElementById('doctor-requests-card'),
  doctorRequestList: document.getElementById('doctor-request-list'),
  studiesPanel: document.getElementById('studies-panel'),
  studiesList: document.getElementById('studies-list'),
  authError: document.getElementById('auth-error-message'),
  stressInput: document.getElementById('stress-input'),
  sleepInput: document.getElementById('sleep-input'),
  analysisBox: document.getElementById('analysis-box'),
  analysisBadge: document.getElementById('analysis-badge'),
  analysisStress: document.getElementById('analysis-stress'),
  analysisRecommendations: document.getElementById('analysis-recommendations')
};

function onElement(element, eventName, handler, options) {
  if (element) element.addEventListener(eventName, handler, options);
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

const ERROR_MESSAGES = {
  UNAUTHORIZED: 'Tu sesión expiró. Inicia sesión de nuevo.',
  CREDENCIALES_INVALIDAS: 'Correo o contraseña incorrectos.',
  CREDENCIALES_INCOMPLETAS: 'Correo y contraseña son obligatorios.',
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
  REQUEST_NOT_FOUND: 'No encontramos esa solicitud.',
  REGISTRATION_FAILED: 'No se pudo completar el registro.',
  UPLOAD_ERROR: 'No se pudo subir el archivo.'
};

function translateError(code, fallback) {
  if (!code) return fallback || '';
  return ERROR_MESSAGES[code] || fallback || code;
}

onElement(elements.button, 'click', startMeasurement);
onElement(elements.stopButton, 'click', stopMeasurement);
onElement(elements.resetButton, 'click', resetMeasurement);
onElement(elements.openLoginButton, 'click', () => toggleAuthCard(elements.authLoginCard, true));
onElement(elements.openRegisterButton, 'click', () => toggleAuthCard(elements.authRegisterCard, true));
// name input removed: Enter key on name is no longer required
onElement(elements.declineProfileButton, 'click', () => { if (elements.profilePrompt) elements.profilePrompt.classList.add('auth-hidden'); hideRegisterPrompt(); state.pendingStudy = null; });
onElement(elements.loginButton, 'click', loginUser);
onElement(elements.closeLoginButton, 'click', () => toggleAuthCard(elements.authLoginCard, false));
onElement(elements.registerButton, 'click', registerUser);
onElement(elements.closeRegisterButton, 'click', () => toggleAuthCard(elements.authRegisterCard, false));
onElement(elements.upgradeProfileButton, 'click', showRegisterPrompt);
onElement(elements.editProfileButton, 'click', openProfileEditor);
onElement(elements.logoutButton, 'click', logout);
onElement(elements.saveProfileButton, 'click', saveProfile);
onElement(elements.closeProfileButton, 'click', () => toggleAuthCard(elements.profileCard, false));
onElement(elements.profilePhotoInput, 'change', previewProfilePhoto);
onElement(elements.sendRequestButton, 'click', sendDoctorRequest);
setStopButtonVisible(false);
initAuth();

onElement(elements.registerPromptSubmit, 'click', upgradeGuestFromPrompt);
onElement(elements.registerPromptCancel, 'click', hideRegisterPrompt);

// Tabs: show/hide sections when clicking tab buttons
function initTabs() {
  const tabs = document.querySelectorAll('.tab-button');
  const sections = ['measurement-panel', 'studies-panel', 'request-panel', 'doctor-requests-card', 'profile-card'];
  function showSection(id) {
    if (id !== 'measurement-panel' && !state.currentUser) {
      showSection('measurement-panel');
      toggleAuthCard(elements.authLoginCard, true);
      showAuthError('Inicia sesion para usar esta seccion.');
      return;
    }

    sections.forEach((s) => {
      const el = document.getElementById(s);
      if (!el) return;
      el.classList.toggle('auth-hidden', s !== id);
    });
    // update active tab
    tabs.forEach((t) => {
      const isActive = t.dataset.target === id;
      t.classList.toggle('active', isActive);
      t.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.target;
      showSection(target);
    });
  });

  // default: show measurement panel
  showSection('measurement-panel');
}

initTabs();

// Hide top auth buttons when scrolling down, show when scrolling up
(function setupScrollHide() {
  const topAuth = document.querySelector('.top-auth');
  if (!topAuth) return;
  let lastY = window.scrollY || 0;
  let ticking = false;

  function onScroll() {
    const y = window.scrollY || 0;
    if (!ticking) {
      window.requestAnimationFrame(() => {
        if (topAuth.classList.contains('is-authenticated')) {
          topAuth.classList.remove('hidden');
          lastY = y;
          ticking = false;
          return;
        }
        if (y > lastY && y > 60) {
          topAuth.classList.add('hidden');
        } else if (y < lastY) {
          topAuth.classList.remove('hidden');
        }
        lastY = y;
        ticking = false;
      });
      ticking = true;
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
})();

function getSelectedContext() {
  const checked = document.querySelector('input[name="activity-context"]:checked');
  return checked ? checked.value : null;
}

document.querySelectorAll('input[name="activity-context"]').forEach((input) => {
  input.addEventListener('change', () => {
    if (elements.reposoHint) elements.reposoHint.style.display = input.value === 'reposo' ? 'block' : 'none';
  });
});

function clearContextError() {
  if (elements.contextSelector) elements.contextSelector.classList.remove('has-error');
  if (elements.contextError) {
    elements.contextError.textContent = '';
    elements.contextError.style.display = 'none';
  }
}

function resetContextSelection() {
  document.querySelectorAll('input[name="activity-context"]').forEach((input) => { input.checked = false; });
  state.activityContext = null;
  clearContextError();
  if (elements.reposoHint) elements.reposoHint.style.display = 'none';
}

async function startMeasurement() {
  hideError();
  clearContextError();

  const context = getSelectedContext();
  if (!context) {
    if (elements.contextSelector) elements.contextSelector.classList.add('has-error');
    if (elements.contextError) {
      elements.contextError.textContent = 'Selecciona cómo te encuentras antes de iniciar la medición.';
      elements.contextError.style.display = 'block';
    }
    if (elements.contextSelector) elements.contextSelector.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  state.activityContext = context;

  setFlowStatus('Preparando');
  // start measurement; if user not logged in, mark as anon
  state.guestName = state.currentUser && state.currentUser.name ? state.currentUser.name : 'anonimo';
  if (elements.nameInput) elements.nameInput.value = '';
  setButton('Iniciando camara...', true);

  if (!canUseCameraHere()) {
    showError(cameraAccessMessage());
    setFlowStatus('Permiso requerido');
    setButton('Intentar de nuevo', false);
    return;
  }

  try {
    state.stream = await openBestCameraStream();
    elements.video.srcObject = state.stream;
    elements.video.style.display = 'block';
    elements.placeholder.style.display = 'none';
    elements.preview.classList.add('active');
    await waitForVideoReady();

    const flashEnabled = await enableTorch();
    if (!flashEnabled) {
      showFlashInstructions();
      return;
    }

    beginCapture();
  } catch (error) {
    showError(cameraAccessMessage(error));
    setFlowStatus('Sin camara');
    setButton('Intentar de nuevo', false);
  }
}

function canUseCameraHere() {
  return window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
}

function cameraAccessMessage(error = null) {
  if (!window.isSecureContext) {
    return 'La camara esta bloqueada porque abriste la app por HTTP desde la red local. Los navegadores solo permiten camara en localhost o HTTPS. Usa http://localhost:3000 en esta computadora, o sirve la app con HTTPS para abrirla desde otro celular/computadora.';
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'Este navegador no expone acceso a camara en esta pagina. Prueba con Chrome/Edge actualizado o abre la app en HTTPS.';
  }

  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return 'El navegador nego el permiso de camara. Revisa el candado de la barra de direcciones y permite la camara para este sitio.';
  }

  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') {
    return 'No encontramos una camara compatible. Si estas en una laptop, prueba desde un celular con camara trasera.';
  }

  return 'No se pudo acceder a la camara. Revisa el permiso del navegador.';
}

async function openBestCameraStream() {
  const attempts = [
    {
      video: {
        facingMode: { exact: 'environment' },
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: FPS, max: FPS }
      },
      audio: false
    },
    {
      video: {
        facingMode: 'environment',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: FPS, max: FPS }
      },
      audio: false
    },
    {
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: FPS, max: FPS }
      },
      audio: false
    }
  ];

  let lastError = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function waitForVideoReady() {
  if (elements.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const done = () => resolve();
    elements.video.addEventListener('loadedmetadata', done, { once: true });
    window.setTimeout(done, 900);
  });
}

async function enableTorch() {
  const track = state.stream?.getVideoTracks()[0];
  if (!track) return false;

  try {
    const capabilities = track.getCapabilities ? track.getCapabilities() : {};
    if (!capabilities.torch) return false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await track.applyConstraints({ advanced: [{ torch: true }] });
        return true;
      } catch {
        await wait(250);
      }
    }
  } catch {
    return false;
  }

  return false;
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function showFlashInstructions() {
  elements.instructions.style.display = 'none';
  showError(androidFlashMessage());
  setFlowStatus('Luz manual');
  setButton('Continuar medicion', false);
  try { elements.button.removeEventListener('click', startMeasurement); } catch (e) {}
  try { elements.button.removeEventListener('click', startGuestSession); } catch (e) {}
  elements.button.addEventListener('click', confirmManualFlash, { once: true });
}

function initAuth() {
  const token = window.localStorage.getItem('avresolutions_token') || window.sessionStorage.getItem('avresolutions_token');
  if (!token) return;
  state.authToken = token;
  fetch('/api/me', {
    headers: { Authorization: `Bearer ${token}` }
  })
    .then((res) => res.ok ? res.json() : Promise.reject())
    .then((data) => {
      state.currentUser = data.user;
      if (data.user) {
        handleLoggedInUser(data.user);
      }
    })
    .catch(() => {
      window.localStorage.removeItem('avresolutions_token');
      state.authToken = null;
      state.currentUser = null;
    });
}

function handleLoggedInUser(user) {
  if (user.role === 'medico') {
    window.location.href = '/doctor.html';
    return;
  }
  state.currentUser = user;
  if (elements.authPanel) {
    elements.authPanel.style.display = 'none';
  }
  if (elements.profilePrompt) {
    elements.profilePrompt.style.display = 'none';
  }
  showUserBanner(user);
  showRoleSections(user);
  fetchStudies();
  if (user.role === 'medico') {
    fetchDoctorRequests();
  }

  // Replace top auth links with a single profile avatar control.
  try {
    const topAuth = document.querySelector('.top-auth');
    if (topAuth) {
      topAuth.innerHTML = '';
      const profileLink = document.createElement('a');
      profileLink.className = 'profile-avatar-link';
      profileLink.href = '/profile.html';
      profileLink.id = 'top-profile-link';
      profileLink.setAttribute('aria-label', 'Ver perfil');
      profileLink.title = 'Ver perfil';

      if (user.profile_photo) {
        const image = document.createElement('img');
        image.src = user.profile_photo;
        image.alt = '';
        profileLink.appendChild(image);
      } else {
        const initials = document.createElement('span');
        initials.textContent = initialsFromName(user.name || user.email || 'U');
        profileLink.appendChild(initials);
      }

      topAuth.appendChild(profileLink);
      topAuth.classList.add('is-authenticated');
    }
  } catch (e) {
    // non-fatal
  }
}

function initialsFromName(value) {
  return value
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'U';
}

function hideAuthPanel() {
  if (elements.authPanel) {
    elements.authPanel.style.display = 'none';
  }
  if (elements.profilePrompt) {
    elements.profilePrompt.style.display = 'none';
  }
}

function showUserBanner(user) {
  if (!elements.userBanner) return;
  elements.userBanner.classList.remove('auth-hidden');
  elements.userNameDisplay.textContent = user.name || 'Usuario';
  elements.userRoleDisplay.textContent = user.role === 'medico' ? 'Médico' : user.role === 'admin' ? 'Administrador' : 'Paciente';
}

function toggleAuthCard(card, show) {
  if (!card) return;
  if (elements.authPanel && show) {
    elements.authPanel.classList.remove('auth-hidden');
    elements.authPanel.style.display = '';
  }
  card.classList.toggle('auth-hidden', !show);
  if (elements.authPanel && !show) {
    const hasOpenCard = [elements.authLoginCard, elements.authRegisterCard]
      .some((item) => item && !item.classList.contains('auth-hidden'));
    if (!hasOpenCard) {
      elements.authPanel.classList.add('auth-hidden');
    }
  }
}

function openProfileEditor() {
  if (!elements.profileCard) return;
  if (!state.currentUser) {
    showAuthError('Debes iniciar sesión primero.');
    return;
  }

  const user = state.currentUser;
  elements.profileName.value = user.name || '';
  elements.profileEmail.value = user.email || '';
  elements.profileAge.value = user.age || '';
  if (elements.profileSex) elements.profileSex.value = user.sex || '';
  elements.profileHeight.value = user.height_cm || '';
  elements.profileWeight.value = user.weight_kg || '';
  if (elements.profileActivityDays) elements.profileActivityDays.value = user.activity_days_per_week || '';
  if (elements.profileActivityMinutes) elements.profileActivityMinutes.value = user.activity_minutes_per_week || '';
  if (elements.profileHealthConditions) elements.profileHealthConditions.value = user.health_conditions || '';
  if (elements.profileMedications) elements.profileMedications.value = user.medications || '';
  if (elements.profileHealthNotes) elements.profileHealthNotes.value = user.health_notes || '';
  if (user.profile_photo) {
    elements.profilePhotoPreview.src = user.profile_photo;
    elements.profilePhotoPreview.style.display = 'block';
  } else {
    elements.profilePhotoPreview.style.display = 'none';
  }
  toggleAuthCard(elements.profileCard, true);
}

function logout() {
  window.localStorage.removeItem('avresolutions_token');
  window.sessionStorage.removeItem('avresolutions_token');
  state.authToken = null;
  state.currentUser = null;
  if (elements.userBanner) elements.userBanner.classList.add('auth-hidden');
  if (elements.studiesPanel) elements.studiesPanel.classList.add('auth-hidden');
  if (elements.requestPanel) elements.requestPanel.classList.add('auth-hidden');
  if (elements.doctorRequestsCard) elements.doctorRequestsCard.classList.add('auth-hidden');
  hideProfileError();
  hideAuthError();
  hideRequestMessage();
  window.location.reload();
}

function previewProfilePhoto() {
  const file = elements.profilePhotoInput.files?.[0];
  if (!file) {
    elements.profilePhotoPreview.src = '';
    elements.profilePhotoPreview.style.display = 'none';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    elements.profilePhotoPreview.src = reader.result;
    elements.profilePhotoPreview.style.display = 'block';
  };
  reader.readAsDataURL(file);
}

function showAuthError(message) {
  if (!elements.authError) return;
  elements.authError.textContent = message;
  elements.authError.style.display = 'block';
}

function hideAuthError() {
  if (!elements.authError) return;
  elements.authError.textContent = '';
  elements.authError.style.display = 'none';
}

function showRequestMessage(message) {
  if (!elements.requestMessage) return;
  elements.requestMessage.textContent = message;
  elements.requestMessage.style.display = 'block';
}

function hideRequestMessage() {
  if (!elements.requestMessage) return;
  elements.requestMessage.textContent = '';
  elements.requestMessage.style.display = 'none';
}

async function startGuestSession() {
  // Start measurement as guest without creating a profile
  hideAuthError();
  const name = (elements.nameInput?.value || '').trim();
  if (!name) {
    showAuthError('Escribe tu nombre para continuar.');
    return;
  }
  state.guestName = name;
  if (elements.nameInput) elements.nameInput.value = '';
  startMeasurement();
}

async function loginUser() {
  hideAuthError();
  const email = elements.loginEmail.value.trim();
  const password = elements.loginPassword.value.trim();
  if (!email || !password) {
    showAuthError('Correo y contraseña son obligatorios.');
    return;
  }

  try {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await response.json();
    if (!response.ok) {
      showAuthError(translateError(data.detail, 'Credenciales inválidas.'));
      return;
    }
    state.authToken = data.user.token;
    window.localStorage.setItem('avresolutions_token', state.authToken);
    handleLoggedInUser(data.user);
    toggleAuthCard(elements.authLoginCard, false);
  } catch (error) {
    showAuthError('Error de red. Intenta de nuevo.');
  }
}

async function registerUser() {
  hideAuthError();
  const name = elements.registerName.value.trim();
  const email = elements.registerEmail.value.trim();
  const password = elements.registerPassword.value.trim();
  const confirm = elements.registerPasswordConfirm ? elements.registerPasswordConfirm.value.trim() : '';

  if (!name || !email || !password || !confirm) {
    showAuthError('Nombre, correo y contraseña son obligatorios.');
    return;
  }

  if (password !== confirm) {
    showAuthError('Las contraseñas no coinciden.');
    return;
  }

  // basic password policy: at least 8 chars, letters and digits
  const minLen = 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /\d/.test(password);
  if (password.length < minLen || !hasLetter || !hasDigit) {
    showAuthError('La contraseña debe tener al menos 8 caracteres e incluir letras y números.');
    return;
  }

  try {
    const body = { name, email, password, role: 'paciente' };
    const response = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) {
      showAuthError(translateError(data.detail, 'No se pudo registrar.'));
      return;
    }
    state.authToken = data.user.token;
    window.localStorage.setItem('avresolutions_token', state.authToken);
    handleLoggedInUser(data.user);
    toggleAuthCard(elements.authRegisterCard, false);
  } catch (error) {
    showAuthError('Error de red. Intenta de nuevo.');
  }
}

async function saveStudyResult(bpm) {
  if (state.studySaved) return;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
    const stressValue = elements.stressInput?.value ? Number(elements.stressInput.value) : null;
    const sleepValue = elements.sleepInput?.value ? Number(elements.sleepInput.value) : null;
    const response = await fetch('/api/studies', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        bpm,
        note: state.lastDebugSignal ? JSON.stringify({ senal_debug: state.lastDebugSignal }) : null,
        context: state.activityContext || null,
        stress_self_report: stressValue,
        sleep_hours: sleepValue,
        hrv_rmssd_ms: state.lastHrv
      })
    });
    const data = await response.json().catch(() => null);
    state.studySaved = true;
    if (data?.analysis) showAnalysis(data.analysis);
    fetchStudies();
  } catch {
    // ignore save errors for now
  }
}

function showAnalysis(analysis) {
  if (!elements.analysisBox) return;
  const recomendaciones = Array.isArray(analysis.recomendaciones) ? analysis.recomendaciones : [];
  const comparacion = analysis.comparacion_poblacional;

  const badgeLabels = {
    baja: 'FC baja vs. tu grupo de edad',
    normal: 'FC dentro de lo típico',
    alta: 'FC alta vs. tu grupo de edad',
    sin_referencia: 'Sin referencia poblacional para tu edad',
    referencia_no_entrenada: 'Comparación poblacional no disponible'
  };

  if (elements.analysisBadge) {
    if (comparacion && badgeLabels[comparacion]) {
      elements.analysisBadge.textContent = badgeLabels[comparacion];
      elements.analysisBadge.dataset.level = comparacion;
      elements.analysisBadge.style.display = '';
    } else {
      elements.analysisBadge.style.display = 'none';
    }
  }

  if (elements.analysisStress) {
    const hrvStress = analysis.nivel_estres_hrv;
    if (typeof hrvStress === 'number') {
      const nivel = stressLevelLabel(hrvStress);
      elements.analysisStress.innerHTML = `<span>Estrés según HRV</span><strong>${hrvStress}/5 · ${nivel}</strong>`;
      elements.analysisStress.dataset.level = nivel.toLowerCase();
      elements.analysisStress.style.display = '';
    } else {
      elements.analysisStress.style.display = 'none';
      elements.analysisStress.innerHTML = '';
      elements.analysisStress.removeAttribute('data-level');
    }
  }

  if (elements.analysisRecommendations) {
    elements.analysisRecommendations.innerHTML = recomendaciones.map((text) => `<li>${text}</li>`).join('');
  }

  elements.analysisBox.style.display = (recomendaciones.length || comparacion) ? 'grid' : 'none';
}

function stressLevelLabel(value) {
  if (value <= 2) return 'Bajo';
  if (value <= 3.4) return 'Moderado';
  return 'Alto';
}

function hideAnalysis() {
  if (!elements.analysisBox) return;
  elements.analysisBox.style.display = 'none';
  if (elements.analysisBadge) {
    elements.analysisBadge.textContent = '';
    elements.analysisBadge.removeAttribute('data-level');
  }
  if (elements.analysisStress) {
    elements.analysisStress.style.display = 'none';
    elements.analysisStress.innerHTML = '';
    elements.analysisStress.removeAttribute('data-level');
  }
  if (elements.analysisRecommendations) elements.analysisRecommendations.innerHTML = '';
}

function showRegisterPrompt() {
  if (!elements.registerPrompt) return;
  elements.registerPrompt.style.display = 'block';
  if (elements.registerPromptEmail) elements.registerPromptEmail.value = '';
  if (elements.registerPromptPassword) elements.registerPromptPassword.value = '';
  if (elements.registerPromptError) elements.registerPromptError.style.display = 'none';
}

function hideRegisterPrompt() {
  if (!elements.registerPrompt) return;
  elements.registerPrompt.style.display = 'none';
  if (elements.registerPromptError) elements.registerPromptError.style.display = 'none';
}

async function upgradeGuestFromPrompt() {
  const email = (elements.registerPromptEmail?.value || '').trim();
  const password = (elements.registerPromptPassword?.value || '').trim();
  if (!email || !password) return showRegisterPromptError('Correo y contraseña son obligatorios.');

  try {
    const body = { name: state.guestName || '', email, password, role: 'paciente' };
    const response = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) {
      return showRegisterPromptError(translateError(data.detail, 'No se pudo crear la cuenta.'));
    }
    if (data.user?.token) {
      state.authToken = data.user.token;
      window.localStorage.setItem('avresolutions_token', state.authToken);
    }
    state.currentUser = data.user;
    hideRegisterPrompt();
    if (elements.profilePrompt) elements.profilePrompt.classList.add('auth-hidden');
    handleLoggedInUser(state.currentUser);

    // if there was a pending study, save it now under the newly created account
    if (state.pendingStudy && state.authToken) {
      try {
        await fetch('/api/studies', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${state.authToken}`
          },
          body: JSON.stringify({ bpm: state.pendingStudy.bpm })
        });
      } catch (e) {
        // ignore save errors for now
      }
      state.pendingStudy = null;
      state.studySaved = true;
    }
  } catch (err) {
    showRegisterPromptError('Error de red. Intenta de nuevo.');
  }
}

function showRegisterPromptError(message) {
  if (!elements.registerPromptError) return;
  elements.registerPromptError.textContent = message;
  elements.registerPromptError.style.display = 'block';
}

async function saveProfile() {
  hideProfileError();
  if (!state.authToken || !state.currentUser) {
    showProfileError('Debes iniciar sesión primero.');
    return;
  }

  const file = elements.profilePhotoInput.files?.[0];
  if (file) {
    try {
      const url = await uploadProfilePhoto(file);
      if (url) {
        elements.profilePhotoPreview.src = url;
      }
    } catch (err) {
      showProfileError(translateError(err.message, 'No se pudo subir la foto de perfil.'));
      return;
    }
  }

  const name = elements.profileName.value.trim();
  const email = elements.profileEmail.value.trim();
  const password = elements.profilePassword.value.trim();
  const age = elements.profileAge.value.trim();
  const height_cm = elements.profileHeight.value.trim();
  const weight_kg = elements.profileWeight.value.trim();
  const sex = elements.profileSex?.value.trim() || '';
  const activity_days_per_week = elements.profileActivityDays?.value.trim() || '';
  const activity_minutes_per_week = elements.profileActivityMinutes?.value.trim() || '';
  const health_conditions = elements.profileHealthConditions?.value.trim() || '';
  const medications = elements.profileMedications?.value.trim() || '';
  const health_notes = elements.profileHealthNotes?.value.trim() || '';

  if (!name || !email) {
    showProfileError('Nombre y correo son obligatorios.');
    return;
  }

  const payload = {
    name,
    email,
    age: age ? Number(age) : null,
    height_cm: height_cm ? Number(height_cm) : null,
    weight_kg: weight_kg ? Number(weight_kg) : null,
    sex: sex || null,
    activity_days_per_week: activity_days_per_week ? Number(activity_days_per_week) : null,
    activity_minutes_per_week: activity_minutes_per_week ? Number(activity_minutes_per_week) : null,
    health_conditions: health_conditions || null,
    medications: medications || null,
    health_notes: health_notes || null
  };
  if (password) payload.password = password;

  try {
    const response = await fetch('/api/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.authToken}`
      },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      showProfileError(translateError(data.detail, 'No se pudo actualizar el perfil.'));
      return;
    }
    state.currentUser = data.user;
    showUserBanner(state.currentUser);
    toggleAuthCard(elements.profileCard, false);
    elements.profilePrompt.classList.add('auth-hidden');
    fetchStudies();
  } catch (error) {
    showProfileError('Error de red. Intenta de nuevo.');
  }
}

function showProfileError(message) {
  if (!elements.profileError) return;
  elements.profileError.textContent = message;
  elements.profileError.style.display = 'block';
}

function hideProfileError() {
  if (!elements.profileError) return;
  elements.profileError.textContent = '';
  elements.profileError.style.display = 'none';
}

async function uploadProfilePhoto(file) {
  const reader = new FileReader();
  const dataUrl = await new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const [metadata, encoded] = dataUrl.split(',');
  const mimeMatch = metadata.match(/data:(image\/[^;]+);base64/);
  if (!mimeMatch) throw new Error('INVALID_IMAGE');

  const response = await fetch('/api/me/photo', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${state.authToken}`
    },
    body: JSON.stringify({ filename: file.name, image_data: encoded })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.detail || 'UPLOAD_ERROR');
  }

  state.currentUser = data.user;
  return data.user.profile_photo;
}

async function fetchStudies() {
  if (!state.authToken || !state.currentUser) return;

  try {
    const response = await fetch('/api/studies', {
      headers: { Authorization: `Bearer ${state.authToken}` }
    });
    const data = await response.json();
    if (!response.ok) return;
    renderStudies(data.studies || []);
  } catch {
    // ignore load errors
  }
}

function renderStudies(studies) {
  if (!elements.studiesList) return;
  if (!studies.length) {
    elements.studiesList.innerHTML = '<div class="empty-state">Aún no hay estudios registrados.</div>';
    return;
  }
  elements.studiesList.innerHTML = studies.map((study, idx) => {
    const date = new Date(study.created_at).toLocaleString('es-ES');
    const patientInfo = state.currentUser.role === 'medico' || state.currentUser.role === 'admin'
      ? `<div class="study-field"><strong>Paciente:</strong> ${escapeHtml(study.patient_name || 'Desconocido')}</div>`
      : '';
    // Attempt to detect debug signal in note
    let hasSignal = false;
    try {
      const noteObj = study.note ? JSON.parse(study.note) : null;
      if (noteObj && Array.isArray(noteObj.senal_debug) && noteObj.senal_debug.length) {
        hasSignal = true;
      }
    } catch (e) {
      hasSignal = false;
    }

    return `
      <article class="study-card">
        <div class="study-field"><strong>Resultado:</strong> ${study.bpm} bpm</div>
        ${patientInfo}
        <div class="study-field"><strong>Fecha:</strong> ${date}</div>
        ${study.note ? `<div class="study-field">${hasSignal ? `<canvas class="mini-signal" data-note='${encodeURIComponent(study.note)}' width="160" height="60"></canvas>` : `<strong>Nota:</strong> ${escapeHtml(study.note)}`}</div>` : ''}
      </article>
    `;
  }).join('');

  // After DOM insertion, draw mini signals
  elements.studiesList.querySelectorAll('canvas.mini-signal').forEach((canvas) => {
    try {
      const note = decodeURIComponent(canvas.dataset.note || '');
      const obj = note ? JSON.parse(note) : null;
      const signal = obj?.senal_debug || [];
      if (Array.isArray(signal) && signal.length) {
        drawSignalOnCanvas(canvas, signal, { stroke: '#e63946', fill: 'rgba(230,57,70,0.06)', label: '' });
      }
    } catch (e) {
      // ignore
    }
  });
}

async function sendDoctorRequest() {
  hideRequestMessage();
  if (!state.authToken || !state.currentUser) {
    showRequestMessage('Debes iniciar sesión como paciente para enviar una solicitud.');
    return;
  }
  if (state.currentUser.role !== 'paciente') {
    showRequestMessage('Solo los pacientes pueden enviar solicitudes.');
    return;
  }

  const doctorEmail = elements.doctorEmailInput.value.trim();
  if (!doctorEmail) {
    showRequestMessage('Ingresa el correo del médico.');
    return;
  }

  try {
    const response = await fetch('/api/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.authToken}`
      },
      body: JSON.stringify({ doctor_email: doctorEmail })
    });
    const data = await response.json();
    if (!response.ok) {
      showRequestMessage(translateError(data.detail, 'No se pudo enviar la solicitud.'));
      return;
    }
    showRequestMessage('Solicitud enviada correctamente.');
    elements.doctorEmailInput.value = '';
  } catch (error) {
    showRequestMessage('Error de red. Intenta de nuevo.');
  }
}

async function fetchDoctorRequests() {
  if (!state.authToken || state.currentUser?.role !== 'medico') return;

  try {
    const response = await fetch('/api/requests', {
      headers: { Authorization: `Bearer ${state.authToken}` }
    });
    const data = await response.json();
    if (!response.ok) return;
    renderDoctorRequests(data.requests || []);
  } catch {
    // ignore load errors
  }
}

function renderDoctorRequests(requests) {
  if (!elements.doctorRequestList) return;
  if (!requests.length) {
    elements.doctorRequestList.innerHTML = '<div class="empty-state">No hay solicitudes pendientes.</div>';
    return;
  }

  elements.doctorRequestList.innerHTML = requests.map((request) => {
    const date = new Date(request.created_at).toLocaleString('es-ES');
    const actions = request.status === 'pending'
      ? `<div class="auth-actions">
          <button class="button primary" data-request-id="${request.id}" data-action="accept">Aceptar</button>
          <button class="button secondary" data-request-id="${request.id}" data-action="reject">Rechazar</button>
        </div>`
      : '';

    return `
      <article class="request-card">
        <div><strong>Paciente:</strong> ${escapeHtml(request.patient_name)}</div>
        <div><strong>Correo:</strong> ${escapeHtml(request.patient_email)}</div>
        <div><strong>Estado:</strong> ${escapeHtml(request.status)}</div>
        <div><strong>Fecha:</strong> ${date}</div>
        ${actions}
      </article>
    `;
  }).join('');

  elements.doctorRequestList.querySelectorAll('button[data-request-id]').forEach((button) => {
    const id = Number(button.dataset.requestId);
    const accept = button.dataset.action === 'accept';
    button.addEventListener('click', () => respondDoctorRequest(id, accept));
  });
}

async function respondDoctorRequest(requestId, accept) {
  if (!state.authToken) return;

  try {
    const response = await fetch(`/api/requests/${requestId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.authToken}`
      },
      body: JSON.stringify({ accept })
    });
    const data = await response.json();
    if (!response.ok) {
      return;
    }
    fetchDoctorRequests();
    fetchStudies();
  } catch {
    // ignore
  }
}

function showRoleSections(user) {
  if (!elements.requestPanel || !elements.doctorRequestsCard || !elements.studiesPanel) return;
  elements.studiesPanel.classList.remove('auth-hidden');
  if (user.role === 'paciente') {
    elements.requestPanel.classList.remove('auth-hidden');
    elements.doctorRequestsCard.classList.add('auth-hidden');
  } else if (user.role === 'medico') {
    elements.requestPanel.classList.add('auth-hidden');
    elements.doctorRequestsCard.classList.remove('auth-hidden');
  } else {
    elements.requestPanel.classList.add('auth-hidden');
    elements.doctorRequestsCard.classList.add('auth-hidden');
  }

  // adjust tab visibility
  document.querySelectorAll('.tab-button').forEach((tab) => {
    const target = tab.dataset.target;
    if (target === 'request-panel') {
      tab.style.display = user.role === 'paciente' ? 'inline-flex' : 'none';
    } else if (target === 'doctor-requests-card') {
      tab.style.display = user.role === 'medico' ? 'inline-flex' : 'none';
    } else {
      tab.style.display = 'inline-flex';
    }
  });
}

function androidFlashMessage() {
  if (/android/i.test(navigator.userAgent)) {
    return 'No se pudo activar el flash automaticamente. En Android funciona mejor con Chrome actualizado y HTTPS. Si tu telefono no permite torch desde navegador, usa una linterna externa o luz directa y continua la medicion.';
  }

  return 'No se pudo activar el flash automaticamente. Usa una fuente de luz externa o activa la linterna si tu dispositivo lo permite, y continua la medicion.';
}

function confirmManualFlash() {
  try { elements.button.removeEventListener('click', startMeasurement); } catch (e) {}
  try { elements.button.removeEventListener('click', startGuestSession); } catch (e) {}
  hideError();
  beginCapture();
}

function beginCapture() {
  setFlowStatus('Estabilizando');
  if (elements.measurementPanel) elements.measurementPanel.classList.add('is-capturing');
  elements.instructions.style.display = 'none';
  elements.progressZone.style.display = 'block';
  elements.signalDots.style.display = 'flex';
  elements.liveChart.style.display = 'block';
  elements.result.style.display = 'block';
  elements.button.style.display = 'none';
  setStopButtonVisible(true);
  elements.resetButton.style.display = 'none';
  elements.chart.style.display = 'none';

  state.redValues = [];
  state.totalSamples = 0;
  state.lastBpm = null;
  state.lastDebugSignal = null;
  state.lastHrv = null;
  hideAnalysis();
  state.measurementStartMs = performance.now();
  state.warmupCompletedMs = null;
  state.stablePeakFoundMs = null;
  state.studySaved = false;
  state.isCapturing = true;
  state.isAnalyzing = false;
  elements.bpmNumber.textContent = '--';
  elements.resultStatus.textContent = 'Estabilizando senal...';
  resetTimingMetrics();
  updatePeakProgress(0, `Ignorando primeros ${WARMUP_SECONDS} s...`);

  window.setTimeout(() => {
    captureFrames();
    drawLiveSignal();
    scheduleAnalysis();
  }, 500);
}

function captureFrames() {
  const context = elements.canvas.getContext('2d');
  const signalSeconds = state.activityContext === 'reposo' ? REPOSO_MAX_SIGNAL_SECONDS : MAX_SIGNAL_SECONDS;
  const maxSamples = signalSeconds * FPS;

  state.captureInterval = window.setInterval(() => {
    if (!state.isCapturing) return;

    context.drawImage(elements.video, 0, 0, 100, 100);
    const pixels = context.getImageData(0, 0, 100, 100).data;
    let redSum = 0;

    for (let i = 0; i < pixels.length; i += 4) {
      redSum += pixels[i];
    }

    state.totalSamples += 1;
    if (state.totalSamples <= WARMUP_SECONDS * FPS) {
      const remainingWarmup = Math.ceil(((WARMUP_SECONDS * FPS) - state.totalSamples) / FPS);
      updatePeakProgress(0, `Estabilizando senal... ${remainingWarmup} s`);
      return;
    }

    if (!state.warmupCompletedMs) {
      state.warmupCompletedMs = performance.now();
      elements.warmupTime.textContent = `${elapsedSeconds(state.measurementStartMs, state.warmupCompletedMs)} s`;
    }

    state.redValues.push(redSum / (pixels.length / 4));
    if (state.redValues.length > maxSamples) {
      state.redValues.splice(0, state.redValues.length - maxSamples);
    }
  }, 1000 / FPS);
}

function drawLiveSignal() {
  if (!state.isCapturing) return;

  const samples = state.redValues.slice(-LIVE_CHART_SECONDS * FPS);
  drawSignalOnCanvas(elements.liveChart, samples, {
    stroke: '#e63946',
    fill: 'rgba(230,57,70,0.08)',
    label: `Senal en vivo - ultimos ${LIVE_CHART_SECONDS} s`
  });

  state.animationFrame = window.requestAnimationFrame(drawLiveSignal);
}

function scheduleAnalysis() {
  window.clearTimeout(state.analysisTimeout);
  state.analysisTimeout = window.setTimeout(analyzeCurrentSignal, ANALYSIS_INTERVAL_MS);
}

async function analyzeCurrentSignal() {
  if (!state.isCapturing || state.isAnalyzing) return;

  const capturedSeconds = state.redValues.length / FPS;
  if (capturedSeconds < MIN_CAPTURE_SECONDS) {
    scheduleAnalysis();
    return;
  }

  state.isAnalyzing = true;

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fps: FPS,
        valores_rojos: state.redValues
      })
    });

    const data = await response.json();

    if (response.ok) {
      state.lastBpm = data.bpm;
      state.lastDebugSignal = data.senal_debug || state.lastDebugSignal;
      state.lastHrv = typeof data.hrv_rmssd_ms === 'number' ? data.hrv_rmssd_ms : state.lastHrv;
      if (!state.stablePeakFoundMs) {
        state.stablePeakFoundMs = performance.now();
        updateStableTiming();
      }
      elements.bpmNumber.textContent = data.bpm;
      elements.resultStatus.textContent = classifyBpm(data.bpm);

      // En reposo seguimos capturando mas alla del primer BPM estable: mas
      // latidos acumulados = RMSSD (HRV) mas confiable. En las demas
      // categorias se detiene igual que siempre, apenas hay un BPM estable.
      const objetivoSegundos = state.activityContext === 'reposo' ? REPOSO_HRV_TARGET_SECONDS : 0;
      const transcurridoTotal = (performance.now() - state.measurementStartMs) / 1000;

      if (objetivoSegundos > 0 && transcurridoTotal < objetivoSegundos) {
        const restante = Math.max(0, Math.ceil(objetivoSegundos - transcurridoTotal));
        setFlowStatus('Afinando HRV');
        updatePeakProgress(REQUIRED_STABLE_INTERVALS, `FC estable — afinando HRV... ${restante} s más`);
        scheduleAnalysis();
        return;
      }

      setFlowStatus('Resultado listo');
      updatePeakProgress(REQUIRED_STABLE_INTERVALS, `${REQUIRED_STABLE_INTERVALS} tiempos estables detectados`);
      stopMeasurement();
      return;
    } else {
      updateFeedback(data.detail, data.picos_detectados || 0);
    }
  } catch {
    updateFeedback('GENERAL', 0);
  } finally {
    state.isAnalyzing = false;
  }

  if (state.isCapturing) scheduleAnalysis();
}

async function stopMeasurement() {
  setFlowStatus(state.lastBpm ? 'Guardado' : 'Detenido');
  state.isCapturing = false;
  state.isAnalyzing = false;
  window.clearInterval(state.captureInterval);
  window.clearTimeout(state.analysisTimeout);
  window.cancelAnimationFrame(state.animationFrame);
  stopCamera();

  elements.progressZone.style.display = 'none';
  elements.signalDots.style.display = 'none';
  setStopButtonVisible(false);
  elements.resetButton.style.display = '';
  elements.preview.classList.remove('active');
  elements.video.style.display = 'none';
  elements.placeholder.style.display = 'flex';

  if (state.lastBpm) {
    const stableText = state.stablePeakFoundMs
      ? `${REQUIRED_STABLE_INTERVALS} tiempos en ${elapsedSeconds(state.warmupCompletedMs, state.stablePeakFoundMs)} s`
      : 'medicion detenida';
    elements.resultStatus.textContent = `${classifyBpm(state.lastBpm)} - ${stableText}`;
    drawSignalOnCanvas(elements.chart, state.lastDebugSignal || state.redValues.slice(-LIVE_CHART_SECONDS * FPS), {
      stroke: '#e63946',
      fill: 'rgba(230,57,70,0.08)',
      label: 'Senal final'
    });
    elements.chart.style.display = 'block';
    // save measurement (server will assign to 'anonimo' if not authenticated)
    await saveStudyResult(state.lastBpm);
  } else {
    elements.bpmNumber.textContent = '--';
    elements.resultStatus.textContent = 'Medicion detenida sin FC estable';
    showError(`No se alcanzaron ${REQUIRED_STABLE_INTERVALS} tiempos estables antes de detener la medicion.`);
  }
}

function updateFeedback(code, peaksDetected) {
  const messages = {
    SIN_DEDO: 'Esperando dedo...',
    SENAL_INSUFICIENTE: 'Capturando senal...',
    BUSCANDO_PULSO: 'Buscando latidos...',
    ESTABILIZANDO_SENAL: 'Validando ritmo...',
    MUCHO_MOVIMIENTO_O_ARRITMIA: 'Ritmo inestable, no te muevas...',
    GENERAL: 'Analizando senal...'
  };

  updatePeakProgress(peaksDetected, messages[code] || messages.GENERAL);
  if (code === 'ESTABILIZANDO_SENAL') {
    setFlowStatus('Validando');
  } else if (code === 'BUSCANDO_PULSO') {
    setFlowStatus('Midiendo');
  }
  if (!state.lastBpm) {
    elements.resultStatus.textContent = messages[code] || messages.GENERAL;
  }
}

function updatePeakProgress(peaksDetected, text) {
  const spikes = Math.min(Math.max(Number(peaksDetected) || 0, 0), REQUIRED_STABLE_INTERVALS);
  elements.progressText.textContent = text;
  elements.peakCount.textContent = `${spikes}/${REQUIRED_STABLE_INTERVALS}`;
  elements.progressFill.style.width = `${(spikes / REQUIRED_STABLE_INTERVALS) * 100}%`;
}

function drawSignalOnCanvas(canvas, signal, options = {}) {
  const context = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const padding = 12;
  const stroke = options.stroke || '#e63946';
  const fill = options.fill || 'transparent';
  const label = options.label || '';

  context.clearRect(0, 0, width, height);
  context.fillStyle = '#f6fbfc';
  context.fillRect(0, 0, width, height);

  context.strokeStyle = 'rgba(37,99,166,0.08)';
  context.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const y = (height / 4) * i;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  if (!Array.isArray(signal) || signal.length < 2) {
    drawChartLabel(context, label || 'Esperando senal...', width);
    return;
  }

  const min = Math.min(...signal);
  const max = Math.max(...signal);
  const range = max - min || 1;

  context.beginPath();
  context.strokeStyle = stroke;
  context.lineWidth = 2;
  context.lineJoin = 'round';

  signal.forEach((value, index) => {
    const x = (index / (signal.length - 1)) * width;
    const y = padding + (1 - (value - min) / range) * (height - padding * 2);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });

  context.stroke();
  context.lineTo(width, height);
  context.lineTo(0, height);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  drawChartLabel(context, label, width);
}

function drawChartLabel(context, label, width) {
  if (!label) return;
  context.fillStyle = 'rgba(95,115,130,0.72)';
  context.font = '10px DM Mono, monospace';
  context.fillText(label, 8, 14, width - 16);
}

function classifyBpm(bpm) {
  if (bpm < 60) return 'Bradicardia (bajo)';
  if (bpm <= 100) return 'Rango normal';
  if (bpm <= 120) return 'Levemente elevado';
  return 'Taquicardia (alto)';
}

function resetMeasurement() {
  if (elements.measurementPanel) elements.measurementPanel.classList.remove('is-capturing');
  resetContextSelection();
  setFlowStatus('Listo');
  state.isCapturing = false;
  state.isAnalyzing = false;
  state.studySaved = false;
  state.lastBpm = null;
  state.lastDebugSignal = null;
  state.lastHrv = null;
  state.totalSamples = 0;
  state.measurementStartMs = null;
  state.warmupCompletedMs = null;
  state.stablePeakFoundMs = null;
  window.clearInterval(state.captureInterval);
  window.clearTimeout(state.analysisTimeout);
  window.cancelAnimationFrame(state.animationFrame);
  stopCamera();
  state.redValues = [];
  if (elements.stressInput) elements.stressInput.value = '';
  if (elements.sleepInput) elements.sleepInput.value = '';
  hideAnalysis();

  elements.result.style.display = 'none';
  elements.error.style.display = 'none';
  elements.progressZone.style.display = 'none';
  elements.signalDots.style.display = 'none';
  elements.liveChart.style.display = 'none';
  elements.chart.style.display = 'none';
  setStopButtonVisible(false);
  elements.resetButton.style.display = 'none';
  elements.instructions.style.display = 'block';
  elements.progressFill.style.width = '0%';
  elements.peakCount.textContent = `0/${REQUIRED_STABLE_INTERVALS}`;
  elements.preview.classList.remove('active');
  elements.video.style.display = 'none';
  elements.placeholder.style.display = 'flex';
  elements.button.style.display = '';
  setButton('Iniciar medicion', false);
  resetTimingMetrics();
}

function stopCamera() {
  if (state.stream) {
    state.stream.getTracks().forEach((track) => track.stop());
    state.stream = null;
  }
}

function showError(message) {
  elements.error.textContent = message;
  elements.error.style.display = 'block';
}

function hideError() {
  elements.error.textContent = '';
  elements.error.style.display = 'none';
}

function setButton(text, disabled) {
  elements.button.textContent = text;
  elements.button.disabled = disabled;
}

function setStopButtonVisible(isVisible) {
  elements.stopButton.hidden = !isVisible;
  elements.stopButton.style.display = isVisible ? '' : 'none';
}

function setFlowStatus(text) {
  if (!elements.flowStatus) return;
  elements.flowStatus.textContent = text;
}

function resetTimingMetrics() {
  elements.metrics.style.display = 'grid';
  elements.warmupTime.textContent = '--';
  elements.stableTime.textContent = '--';
}

function updateStableTiming() {
  if (!state.warmupCompletedMs || !state.stablePeakFoundMs) return;
  elements.stableTime.textContent = `${elapsedSeconds(state.warmupCompletedMs, state.stablePeakFoundMs)} s`;
}

function elapsedSeconds(startMs, endMs) {
  if (!startMs || !endMs) return '--';
  return ((endMs - startMs) / 1000).toFixed(1);
}
