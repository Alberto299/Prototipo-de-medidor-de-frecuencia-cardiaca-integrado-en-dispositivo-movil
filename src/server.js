require('dotenv').config();
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { readFile, writeFile } = require('node:fs/promises');
const { networkInterfaces } = require('node:os');
const { extname, join, normalize } = require('node:path');
const { randomUUID } = require('node:crypto');

const {
  initDatabase,
  createUser,
  loginUser,
  findUserByToken,
  findUserById,
  updateUserProfile,
  createStudy,
  getStudiesForUser,
  findOrCreateAnonUser,
  findDoctorByEmail,
  getAllDoctors,
  createRequest,
  getRequestsForDoctor,
  getRequestsForPatient,
  respondRequest,
  getAssignedPatients,
  updateDoctorPatientComment,
  getStudiesForPatientAsDoctor,
  getStudyHistoryForAnalysis
} = require('./db');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PYTHON = process.env.PYTHON || 'python';
const ROOT = join(__dirname, '..');
const PUBLIC_DIR = join(ROOT, 'public');
const UPLOADS_DIR = join(PUBLIC_DIR, 'uploads');
const PYTHON_SCRIPT = join(ROOT, 'python', 'heart_rate.py');
const ANALYSIS_SCRIPT = join(ROOT, 'python', 'analisis_medicion.py');
const MAX_BODY_BYTES = 6 * 1024 * 1024;

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml; charset=utf-8'
};

const roles = ['paciente', 'medico', 'admin'];

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/api/medir') {
      const payload = await readJsonBody(req);
      const result = await runPython(PYTHON_SCRIPT, 'measure', payload);
      return sendJson(res, result.statusCode || 200, result.body);
    }

    if (req.method === 'POST' && req.url === '/api/debug-senal') {
      const payload = await readJsonBody(req);
      const result = await runPython(PYTHON_SCRIPT, 'debug', payload);
      return sendJson(res, result.statusCode || 200, result.body);
    }

    if (req.method === 'POST' && req.url === '/api/register') {
      const payload = await readJsonBody(req);
      const auth = parseAuthHeader(req.headers['authorization']);
      const currentUser = auth ? await findUserByToken(auth) : null;

      if (!payload.is_guest && (!payload.email || !payload.password)) {
        payload.is_guest = true;
      }

      if (currentUser && currentUser.is_guest === 1 && !payload.is_guest && payload.email && payload.password) {
        return applyUserProfileUpdate(res, currentUser.id, payload);
      }

      try {
        const user = await createUser(payload);
        return sendJson(res, 201, { user: sanitizeUser(user) });
      } catch (error) {
        const detail = error.message || 'REGISTRATION_FAILED';
        return sendJson(res, 400, { detail });
      }
    }

    if (req.method === 'POST' && req.url === '/api/login') {
      const payload = await readJsonBody(req);
      const user = await loginUser(payload.email, payload.password);
      if (!user) return sendJson(res, 401, { detail: 'CREDENCIALES_INVALIDAS' });
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    if (req.method === 'GET' && req.url === '/api/me') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    if (req.method === 'PATCH' && req.url === '/api/me') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      const payload = await readJsonBody(req);
      return applyUserProfileUpdate(res, user.id, payload);
    }

    if (req.method === 'POST' && req.url === '/api/me/photo') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      const payload = await readJsonBody(req);
      if (!payload.image_data) {
        return sendJson(res, 400, { detail: 'IMAGE_DATA_REQUIRED' });
      }
      let filename;
      try {
        filename = await saveProfilePhoto(payload.image_data);
      } catch (error) {
        if (error.message === 'INVALID_IMAGE') {
          return sendJson(res, 400, { detail: 'INVALID_IMAGE' });
        }
        throw error;
      }
      return applyUserProfileUpdate(res, user.id, { profile_photo: `/uploads/${filename}` });
    }

    if (req.method === 'POST' && req.url === '/api/studies') {
      const auth = parseAuthHeader(req.headers['authorization']);
      let user = auth ? await findUserByToken(auth) : null;
      const payload = await readJsonBody(req);
      if (!user) {
        // use or create an 'anonimo' user to attach studies
        user = await findOrCreateAnonUser();
      }

      // La cuenta 'anonimo' es compartida por todas las mediciones sin
      // sesion iniciada (ver findOrCreateAnonUser). Si le pasaramos su
      // "historial" al motor de analisis, mezclariamos mediciones de
      // personas distintas en el mismo calculo de baseline de HRV y de
      // patrones personales (ambos asumen que el historial es de una sola
      // persona). Para esa cuenta compartida no se le pasa historial: la
      // comparacion poblacional de la medicion puntual sigue funcionando
      // igual, pero no se calculan HRV-vs-baseline ni patrones personales.
      const isSharedAnonAccount = user.is_guest === 1 && user.name === 'anonimo';

      let analysis = null;
      try {
        const historial = isSharedAnonAccount ? [] : await getStudyHistoryForAnalysis(user.id);
        const result = await runPython(ANALYSIS_SCRIPT, 'evaluar', {
          fc_bpm: payload.bpm,
          categoria: payload.context || null,
          edad: user.age ?? null,
          nivel_estres_auto: payload.stress_self_report ?? null,
          hrv_rmssd_ms: payload.hrv_rmssd_ms ?? null,
          horas_sueno: payload.sleep_hours ?? null,
          historial,
          perfil: buildPerfilPayload(user)
        });
        if (result.statusCode === 200) {
          analysis = result.body;
        }
      } catch (error) {
        console.error('Error en analisis de medicion:', error);
      }

      const study = await createStudy({
        user_id: user.id,
        bpm: payload.bpm,
        note: payload.note || null,
        context: payload.context || null,
        stress_self_report: payload.stress_self_report ?? null,
        sleep_hours: payload.sleep_hours ?? null,
        hrv_rmssd_ms: payload.hrv_rmssd_ms ?? null,
        stress_hrv: analysis ? analysis.nivel_estres_hrv : null,
        stress_combined: analysis ? analysis.nivel_estres_combinado : null,
        population_comparison: analysis ? analysis.comparacion_poblacional : null
      });

      return sendJson(res, 201, { study, analysis });
    }

    if (req.method === 'GET' && req.url === '/api/studies') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      const studies = await getStudiesForUser(user);
      return sendJson(res, 200, { studies });
    }

    if (req.method === 'GET' && req.url === '/api/me/patterns') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      const historial = await getStudyHistoryForAnalysis(user.id);
      const result = await runPython(ANALYSIS_SCRIPT, 'patrones', { historial, perfil: buildPerfilPayload(user) });
      return sendJson(res, result.statusCode || 200, result.body);
    }

    if (req.method === 'GET' && req.url === '/api/doctors') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'paciente') return sendJson(res, 403, { detail: 'ONLY_PATIENTS' });
      const doctors = await getAllDoctors();
      return sendJson(res, 200, { doctors });
    }

    if (req.method === 'POST' && req.url === '/api/requests') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'paciente') return sendJson(res, 403, { detail: 'ONLY_PATIENTS' });
      const payload = await readJsonBody(req);
      let doctor = null;
      if (payload.doctor_id) {
        const candidate = await findUserById(Number(payload.doctor_id));
        doctor = candidate && candidate.role === 'medico' ? candidate : null;
      } else if (payload.doctor_email) {
        doctor = await findDoctorByEmail(payload.doctor_email);
      }
      if (!doctor) return sendJson(res, 404, { detail: 'DOCTOR_NOT_FOUND' });
      const request = await createRequest({ patient_id: user.id, doctor_id: doctor.id });
      return sendJson(res, 201, { request });
    }

    if (req.method === 'GET' && req.url === '/api/requests') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role === 'medico') {
        const requests = await getRequestsForDoctor(user.id);
        return sendJson(res, 200, { requests });
      }
      if (user.role === 'paciente') {
        const requests = await getRequestsForPatient(user.id);
        return sendJson(res, 200, { requests });
      }
      return sendJson(res, 403, { detail: 'UNSUPPORTED_ROLE' });
    }

    if (req.method === 'GET' && req.url === '/api/doctor/patients') {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'medico') return sendJson(res, 403, { detail: 'ONLY_DOCTORS' });
      const patients = await getAssignedPatients(user.id);
      return sendJson(res, 200, { patients: patients.map(sanitizePatientForDoctor) });
    }

    if (req.method === 'GET' && req.url.startsWith('/api/doctor/patients/') && req.url.endsWith('/studies')) {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'medico') return sendJson(res, 403, { detail: 'ONLY_DOCTORS' });
      const patientId = Number(req.url.split('/')[4]);
      if (!Number.isFinite(patientId)) return sendJson(res, 400, { detail: 'INVALID_PATIENT' });
      try {
        const studies = await getStudiesForPatientAsDoctor(user.id, patientId);
        return sendJson(res, 200, { studies });
      } catch (error) {
        if (error.message === 'PATIENT_NOT_ASSIGNED') {
          return sendJson(res, 403, { detail: 'PATIENT_NOT_ASSIGNED' });
        }
        throw error;
      }
    }

    if (req.method === 'GET' && req.url.startsWith('/api/doctor/patients/') && req.url.endsWith('/patterns')) {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'medico') return sendJson(res, 403, { detail: 'ONLY_DOCTORS' });
      const patientId = Number(req.url.split('/')[4]);
      if (!Number.isFinite(patientId)) return sendJson(res, 400, { detail: 'INVALID_PATIENT' });
      try {
        const historial = await getStudiesForPatientAsDoctor(user.id, patientId);
        const patient = await findUserById(patientId);
        const result = await runPython(ANALYSIS_SCRIPT, 'patrones', { historial, perfil: buildPerfilPayload(patient) });
        return sendJson(res, result.statusCode || 200, result.body);
      } catch (error) {
        if (error.message === 'PATIENT_NOT_ASSIGNED') {
          return sendJson(res, 403, { detail: 'PATIENT_NOT_ASSIGNED' });
        }
        throw error;
      }
    }

    if (req.method === 'PATCH' && req.url.startsWith('/api/doctor/patients/') && req.url.endsWith('/comment')) {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'medico') return sendJson(res, 403, { detail: 'ONLY_DOCTORS' });
      const patientId = Number(req.url.split('/')[4]);
      if (!Number.isFinite(patientId)) return sendJson(res, 400, { detail: 'INVALID_PATIENT' });
      const payload = await readJsonBody(req);
      try {
        const comment = await updateDoctorPatientComment({
          doctor_id: user.id,
          patient_id: patientId,
          comment: payload.comment
        });
        return sendJson(res, 200, { comment });
      } catch (error) {
        if (error.message === 'PATIENT_NOT_ASSIGNED') {
          return sendJson(res, 403, { detail: 'PATIENT_NOT_ASSIGNED' });
        }
        throw error;
      }
    }

    if (req.method === 'PATCH' && req.url.startsWith('/api/requests/')) {
      const auth = parseAuthHeader(req.headers['authorization']);
      const user = await findUserByToken(auth);
      if (!user) return sendJson(res, 401, { detail: 'UNAUTHORIZED' });
      if (user.role !== 'medico') return sendJson(res, 403, { detail: 'ONLY_DOCTORS' });
      const requestId = Number(req.url.split('/').pop());
      const payload = await readJsonBody(req);
      const updated = await respondRequest(requestId, payload.accept === true);
      if (!updated) return sendJson(res, 404, { detail: 'REQUEST_NOT_FOUND' });
      return sendJson(res, 200, { request: updated });
    }

    if (req.method === 'GET') {
      return serveStatic(req, res);
    }

    sendJson(res, 405, { detail: 'METHOD_NOT_ALLOWED' });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    const message = error?.message || error?.publicMessage || 'SERVER_ERROR';
    sendJson(res, statusCode, { detail: message });
  }
});

(async () => {
  try {
    await initDatabase();
    server.listen(PORT, HOST, () => {
      console.log(`AVResolutions listo en http://localhost:${PORT}`);
      for (const address of getLocalAddresses()) {
        console.log(`Red local: http://${address}:${PORT}`);
      }
      console.log('Nota: la camara solo funciona en localhost o con HTTPS.');
    });
  } catch (error) {
    console.error('Error al iniciar la base de datos:', error);
    process.exit(1);
  }
})();

function getLocalAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item.address);
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const filePath = normalize(join(PUBLIC_DIR, pathname));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendText(res, 403, 'Forbidden');
  }

  try {
    const data = await readFile(filePath);
    const type = contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store, max-age=0'
    });
    res.end(data);
  } catch {
    sendText(res, 404, 'Not found');
  }
}

function parseAuthHeader(header) {
  if (!header) return null;
  const match = String(header).match(/^Bearer\s+([A-Za-z0-9]+)$/i);
  return match ? match[1] : null;
}

// Firma de bytes (magic numbers) de los formatos de imagen que aceptamos.
// No confiamos en la extension ni en el nombre de archivo que manda el
// cliente (son controlables por quien hace la peticion): la extension real
// con la que se guarda y se sirve el archivo sale de inspeccionar el
// contenido, para que no se pueda subir un .html/.svg con JS embebido
// disfrazado de "foto de perfil" y que luego se sirva como HTML ejecutable.
const IMAGE_SIGNATURES = [
  { ext: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { ext: 'jpg', bytes: [0xff, 0xd8, 0xff] },
  { ext: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  {
    ext: 'webp',
    bytes: [0x52, 0x49, 0x46, 0x46],
    extraCheck: (buffer) => buffer.length >= 12 && buffer.toString('ascii', 8, 12) === 'WEBP'
  }
];

function detectImageExtension(buffer) {
  for (const signature of IMAGE_SIGNATURES) {
    const matches = signature.bytes.every((byte, index) => buffer[index] === byte);
    if (matches && (!signature.extraCheck || signature.extraCheck(buffer))) {
      return signature.ext;
    }
  }
  return null;
}

async function saveProfilePhoto(base64Data) {
  const buffer = Buffer.from(base64Data, 'base64');
  const extension = detectImageExtension(buffer);
  if (!extension) {
    throw new Error('INVALID_IMAGE');
  }

  const safeName = `${randomUUID()}.${extension}`;
  const outPath = normalize(join(UPLOADS_DIR, safeName));
  if (!outPath.startsWith(UPLOADS_DIR)) {
    throw new Error('INVALID_IMAGE');
  }
  await writeFile(outPath, buffer);
  return safeName;
}

async function applyUserProfileUpdate(res, userId, payload) {
  try {
    const updated = await updateUserProfile(userId, payload);
    return sendJson(res, 200, { user: sanitizeUser(updated) });
  } catch (error) {
    // Errores de validacion normales (email duplicado, rol invalido, codigo
    // invalido): deben responder 400, no tumbar la peticion como si fuera
    // un error de servidor.
    const detail = error.message || 'UPDATE_FAILED';
    return sendJson(res, 400, { detail });
  }
}

function buildPerfilPayload(user) {
  if (!user) return null;
  return {
    edad: user.age ?? null,
    sexo: user.sex ?? null,
    altura_cm: user.height_cm ?? null,
    peso_kg: user.weight_kg ?? null,
    dias_actividad_semana: user.activity_days_per_week ?? null,
    minutos_actividad_semana: user.activity_minutes_per_week ?? null,
    condiciones_salud: user.health_conditions ?? null,
    medicamentos: user.medications ?? null
  };
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    token: user.token,
    profile_photo: user.profile_photo,
    age: user.age,
    height_cm: user.height_cm,
    weight_kg: user.weight_kg,
    sex: user.sex,
    activity_days_per_week: user.activity_days_per_week,
    activity_minutes_per_week: user.activity_minutes_per_week,
    health_conditions: user.health_conditions,
    medications: user.medications,
    health_notes: user.health_notes,
    is_guest: user.is_guest === 1,
    created_at: user.created_at
  };
}

function sanitizePatientForDoctor(patient) {
  return {
    id: patient.id,
    name: patient.name,
    email: patient.email,
    profile_photo: patient.profile_photo,
    age: patient.age,
    height_cm: patient.height_cm,
    weight_kg: patient.weight_kg,
    sex: patient.sex,
    activity_days_per_week: patient.activity_days_per_week,
    activity_minutes_per_week: patient.activity_minutes_per_week,
    health_conditions: patient.health_conditions,
    medications: patient.medications,
    health_notes: patient.health_notes,
    assigned_at: patient.assigned_at,
    doctor_comment: patient.doctor_comment,
    comment_updated_at: patient.comment_updated_at,
    study_count: Number(patient.study_count || 0),
    avg_bpm: patient.avg_bpm,
    last_bpm: patient.last_bpm,
    last_study_at: patient.last_study_at
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        const error = new Error('Payload too large');
        error.statusCode = 413;
        error.publicMessage = 'PAYLOAD_TOO_LARGE';
        reject(error);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        const error = new Error('Invalid JSON');
        error.statusCode = 400;
        error.publicMessage = 'INVALID_JSON';
        reject(error);
      }
    });

    req.on('error', reject);
  });
}

function runPython(scriptPath, action, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [scriptPath, action], {
      cwd: ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        // Fuerza a Python a abrir stdin/stdout/stderr en UTF-8 desde el
        // arranque (en Windows a veces heredan el codepage de la consola,
        // p. ej. cp1252, lo que corrompe acentos y eñes en el JSON).
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1'
      }
    });

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdin.setDefaultEncoding('utf8');

    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);

    child.on('close', (code) => {
      if (code !== 0 && !stdout) {
        const error = new Error(stderr || 'Python process failed');
        error.statusCode = 500;
        error.publicMessage = 'PYTHON_PROCESS_ERROR';
        reject(error);
        return;
      }

      try {
        const parsed = JSON.parse(stdout);
        resolve({
          statusCode: parsed.ok ? 200 : parsed.status_code || 422,
          body: parsed.ok ? parsed.data : { detail: parsed.detail, ...parsed.meta }
        });
      } catch {
        const error = new Error(stderr || stdout || 'Invalid Python response');
        error.statusCode = 500;
        error.publicMessage = 'INVALID_PYTHON_RESPONSE';
        reject(error);
      }
    });

    child.stdin.end(JSON.stringify(payload));
  });
}

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0'
  });
  res.end(JSON.stringify(body));
}

function sendText(res, statusCode, body) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0'
  });
  res.end(body);
}
