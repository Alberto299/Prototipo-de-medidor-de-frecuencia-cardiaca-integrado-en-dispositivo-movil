const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');

const MYSQL_HOST = process.env.MYSQL_HOST || '127.0.0.1';
const MYSQL_PORT = Number(process.env.MYSQL_PORT || 3306);
const MYSQL_USER = process.env.MYSQL_USER || 'root';
const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || '';
const MYSQL_DATABASE = process.env.MYSQL_DATABASE || 'avresolutions';

const ROLES = ['paciente', 'medico', 'admin'];

// Salt fijo legado: las cuentas creadas antes de introducir password_salt
// por usuario usaban este unico valor para TODAS las contrasenas. Se
// conserva solo para poder reconocer y migrar esas cuentas viejas en su
// siguiente login exitoso (ver loginUser). Las cuentas nuevas usan un salt
// aleatorio por usuario, generado en createUser/updateUserProfile.
const LEGACY_FIXED_SALT = 'avresolutions-salt';

let pool;
let resolvedMedicoCode;
let resolvedAdminCode;

function generateRegistrationCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function getMedicoCode() {
  if (!resolvedMedicoCode) {
    resolvedMedicoCode = process.env.MEDICO_CODE || generateRegistrationCode();
    if (!process.env.MEDICO_CODE) {
      console.warn(`[AVResolutions] MEDICO_CODE no esta definido en .env. Se genero uno temporal para esta ejecucion: ${resolvedMedicoCode}`);
      console.warn('[AVResolutions] Este codigo cambia cada vez que reinicias el servidor. Define MEDICO_CODE en tu .env para fijarlo.');
    }
  }
  return resolvedMedicoCode;
}

function getAdminCode() {
  if (!resolvedAdminCode) {
    resolvedAdminCode = process.env.ADMIN_CODE || generateRegistrationCode();
    if (!process.env.ADMIN_CODE) {
      console.warn(`[AVResolutions] ADMIN_CODE no esta definido en .env. Se genero uno temporal para esta ejecucion: ${resolvedAdminCode}`);
      console.warn('[AVResolutions] Este codigo cambia cada vez que reinicias el servidor. Define ADMIN_CODE en tu .env para fijarlo.');
    }
  }
  return resolvedAdminCode;
}

function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPassword(password, salt) {
  return crypto
    .scryptSync(String(password), salt, 64)
    .toString('hex');
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: MYSQL_HOST,
      port: MYSQL_PORT,
      user: MYSQL_USER,
      password: MYSQL_PASSWORD,
      database: MYSQL_DATABASE,
      connectionLimit: 10,
      waitForConnections: true,
      decimalNumbers: true,
      charset: 'utf8mb4'
    });
  }
  return pool;
}

async function initDatabase() {
  const adminConnection = await mysql.createConnection({
    host: MYSQL_HOST,
    port: MYSQL_PORT,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD,
    multipleStatements: true
  });

  await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${MYSQL_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  await adminConnection.end();

  const db = await getPool();

  await db.execute(
    `CREATE TABLE IF NOT EXISTS users (
      id INT NOT NULL AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(150) UNIQUE,
      password_hash CHAR(128),
      role ENUM('paciente','medico','admin') NOT NULL DEFAULT 'paciente',
      token CHAR(64) UNIQUE NOT NULL,
      profile_photo VARCHAR(255),
      age SMALLINT,
      height_cm SMALLINT,
      weight_kg DECIMAL(5,2),
      sex VARCHAR(30),
      activity_days_per_week TINYINT,
      activity_minutes_per_week SMALLINT,
      health_conditions TEXT,
      medications TEXT,
      health_notes TEXT,
      is_guest TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  );

  await ensureUserProfileColumns(db);

  await db.execute(
    `CREATE TABLE IF NOT EXISTS studies (
      id INT NOT NULL AUTO_INCREMENT,
      user_id INT NOT NULL,
      doctor_id INT,
      bpm DECIMAL(5,1) NOT NULL,
      note TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      INDEX (user_id),
      INDEX (doctor_id),
      CONSTRAINT fk_study_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_study_doctor FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  );

  await ensureStudyColumns(db);

  await db.execute(
    `CREATE TABLE IF NOT EXISTS requests (
      id INT NOT NULL AUTO_INCREMENT,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      INDEX (patient_id),
      INDEX (doctor_id),
      CONSTRAINT fk_request_patient FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_request_doctor FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS assignments (
      id INT NOT NULL AUTO_INCREMENT,
      doctor_id INT NOT NULL,
      patient_id INT NOT NULL,
      assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY doctor_patient (doctor_id, patient_id),
      INDEX (patient_id),
      CONSTRAINT fk_assignment_doctor FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_assignment_patient FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  );

  await db.execute(
    `CREATE TABLE IF NOT EXISTS doctor_patient_comments (
      id INT NOT NULL AUTO_INCREMENT,
      doctor_id INT NOT NULL,
      patient_id INT NOT NULL,
      comment TEXT,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY doctor_patient_comment (doctor_id, patient_id),
      INDEX (patient_id),
      CONSTRAINT fk_comment_doctor FOREIGN KEY (doctor_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_comment_patient FOREIGN KEY (patient_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  );

  const uploadsPath = path.join(__dirname, '..', 'public', 'uploads');
  if (!fs.existsSync(uploadsPath)) {
    fs.mkdirSync(uploadsPath, { recursive: true });
  }
}

async function ensureUserProfileColumns(db) {
  const columns = [
    ['sex', 'VARCHAR(30)'],
    ['activity_days_per_week', 'TINYINT'],
    ['activity_minutes_per_week', 'SMALLINT'],
    ['health_conditions', 'TEXT'],
    ['medications', 'TEXT'],
    ['health_notes', 'TEXT'],
    ['password_salt', 'VARCHAR(32)']
  ];

  for (const [name, definition] of columns) {
    const [rows] = await db.query(`SHOW COLUMNS FROM users LIKE ?`, [name]);
    if (!rows.length) {
      await db.execute(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
    }
  }
}

async function ensureStudyColumns(db) {
  const columns = [
    ['context', 'VARCHAR(30)'],
    ['stress_self_report', 'TINYINT'],
    ['sleep_hours', 'DECIMAL(3,1)'],
    ['hrv_rmssd_ms', 'DECIMAL(6,1)'],
    ['stress_hrv', 'DECIMAL(3,1)'],
    ['stress_combined', 'DECIMAL(3,1)'],
    ['population_comparison', 'VARCHAR(30)']
  ];

  for (const [name, definition] of columns) {
    const [rows] = await db.query(`SHOW COLUMNS FROM studies LIKE ?`, [name]);
    if (!rows.length) {
      await db.execute(`ALTER TABLE studies ADD COLUMN ${name} ${definition}`);
    }
  }
}

async function query(sql, params) {
  const db = await getPool();
  const [rows] = await db.execute(sql, params);
  return rows;
}

async function createUser({ name, email = null, password = null, role = 'paciente', code = null, is_guest = false }) {
  email = email?.toLowerCase() || null;

  if (!ROLES.includes(role)) {
    throw new Error('ROL_INVALIDO');
  }

  if (role !== 'paciente') {
    const expected = role === 'medico' ? getMedicoCode() : getAdminCode();
    if (!code || code !== expected) {
      throw new Error('CODIGO_INVALIDO');
    }
  }

  if (!name || typeof name !== 'string' || name.trim().length < 2) {
    throw new Error('NOMBRE_INVALIDO');
  }

  if (!is_guest) {
    if (!email || !password) {
      throw new Error('CREDENCIALES_INCOMPLETAS');
    }
  }

  const token = generateToken();
  const password_salt = password ? generateSalt() : null;
  const password_hash = password ? hashPassword(password, password_salt) : null;

  const result = await query(
    `INSERT INTO users (name, email, password_hash, password_salt, role, token, is_guest)
     VALUES (?, ?, ?, ?, ?, ?, ?);`,
    [name.trim(), email, password_hash, password_salt, role, token, is_guest ? 1 : 0]
  );

  return { id: result.insertId, name: name.trim(), email, role, token, is_guest: is_guest ? 1 : 0 };
}

async function findUserByEmail(email) {
  if (!email) return null;
  const rows = await query(`SELECT * FROM users WHERE email = ? LIMIT 1`, [email.toLowerCase()]);
  return rows[0] || null;
}

async function findUserByToken(token) {
  if (!token) return null;
  const rows = await query(`SELECT * FROM users WHERE token = ? LIMIT 1`, [token]);
  return rows[0] || null;
}

async function findUserById(userId) {
  if (!userId) return null;
  const rows = await query(`SELECT * FROM users WHERE id = ? LIMIT 1`, [userId]);
  return rows[0] || null;
}

async function loginUser(email, password) {
  const user = await findUserByEmail(email);
  if (!user || !user.password_hash) {
    return null;
  }

  if (user.password_salt) {
    const hash = hashPassword(password, user.password_salt);
    if (hash !== user.password_hash) {
      return null;
    }
    return user;
  }

  // Cuenta creada antes de tener salt por usuario: verifica contra el salt
  // fijo legado y, si coincide, migra silenciosamente a un salt aleatorio
  // propio para que deje de compartir salt con el resto de las cuentas.
  const legacyHash = hashPassword(password, LEGACY_FIXED_SALT);
  if (legacyHash !== user.password_hash) {
    return null;
  }

  const newSalt = generateSalt();
  const newHash = hashPassword(password, newSalt);
  await query(`UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?`, [newHash, newSalt, user.id]);
  user.password_hash = newHash;
  user.password_salt = newSalt;
  return user;
}

async function updateUserProfile(userId, {
  age,
  height_cm,
  weight_kg,
  sex,
  activity_days_per_week,
  activity_minutes_per_week,
  health_conditions,
  medications,
  health_notes,
  profile_photo,
  name,
  email,
  password,
  role,
  code
}) {
  const updates = [];
  const values = [];

  if (typeof name === 'string' && name.trim()) {
    updates.push('name = ?');
    values.push(name.trim());
  }

  if (email != null) {
    const normalizedEmail = email.toLowerCase();
    const existing = await findUserByEmail(normalizedEmail);
    if (existing && existing.id !== userId) {
      throw new Error('EMAIL_DUPLICADO');
    }
    updates.push('email = ?');
    values.push(normalizedEmail);
  }

  if (password) {
    const newSalt = generateSalt();
    updates.push('password_hash = ?', 'password_salt = ?');
    values.push(hashPassword(password, newSalt), newSalt);
  }

  if (typeof role === 'string') {
    if (!ROLES.includes(role)) {
      throw new Error('ROL_INVALIDO');
    }
    if (role !== 'paciente') {
      const expected = role === 'medico' ? getMedicoCode() : getAdminCode();
      if (!code || code !== expected) {
        throw new Error('CODIGO_INVALIDO');
      }
    }
    updates.push('role = ?');
    values.push(role);
  }

  if (age != null) {
    const ageNum = Number(age);
    updates.push('age = ?');
    values.push(Number.isFinite(ageNum) ? ageNum : null);
  }
  if (height_cm != null) {
    const heightNum = Number(height_cm);
    updates.push('height_cm = ?');
    values.push(Number.isFinite(heightNum) ? heightNum : null);
  }
  if (weight_kg != null) {
    const weightNum = Number(weight_kg);
    updates.push('weight_kg = ?');
    values.push(Number.isFinite(weightNum) ? weightNum : null);
  }
  if (sex != null) {
    updates.push('sex = ?');
    values.push(String(sex).trim() || null);
  }
  if (activity_days_per_week != null) {
    const days = Number(activity_days_per_week);
    updates.push('activity_days_per_week = ?');
    values.push(Number.isFinite(days) ? Math.min(Math.max(days, 0), 7) : null);
  }
  if (activity_minutes_per_week != null) {
    const minutes = Number(activity_minutes_per_week);
    updates.push('activity_minutes_per_week = ?');
    values.push(Number.isFinite(minutes) ? Math.max(minutes, 0) : null);
  }
  if (health_conditions != null) {
    updates.push('health_conditions = ?');
    values.push(String(health_conditions).trim() || null);
  }
  if (medications != null) {
    updates.push('medications = ?');
    values.push(String(medications).trim() || null);
  }
  if (health_notes != null) {
    updates.push('health_notes = ?');
    values.push(String(health_notes).trim() || null);
  }
  if (profile_photo) {
    updates.push('profile_photo = ?');
    values.push(profile_photo);
  }

  if ((email || password) && !updates.includes('is_guest = ?')) {
    updates.push('is_guest = ?');
    values.push(0);
  }

  if (!updates.length) return await findUserById(userId);

  values.push(userId);
  await query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
  const rows = await query(`SELECT * FROM users WHERE id = ? LIMIT 1`, [userId]);
  return rows[0] || null;
}

const STUDY_CONTEXTS = ['reposo', 'actividad_fisica_intensa', 'actividad_cotidiana'];
const POPULATION_COMPARISONS = ['baja', 'normal', 'alta', 'sin_referencia', 'referencia_no_entrenada'];

function clampOrNull(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.min(Math.max(num, min), max);
}

async function createStudy({
  user_id,
  bpm,
  note = null,
  doctor_id = null,
  context = null,
  stress_self_report = null,
  sleep_hours = null,
  hrv_rmssd_ms = null,
  stress_hrv = null,
  stress_combined = null,
  population_comparison = null
}) {
  const safeContext = STUDY_CONTEXTS.includes(context) ? context : null;
  const safeStressSelf = stress_self_report != null ? clampOrNull(stress_self_report, 1, 5) : null;
  const safeSleepHours = sleep_hours != null ? clampOrNull(sleep_hours, 0, 24) : null;
  const safeHrv = hrv_rmssd_ms != null ? clampOrNull(hrv_rmssd_ms, 0, 500) : null;
  const safeStressHrv = stress_hrv != null ? clampOrNull(stress_hrv, 1, 5) : null;
  const safeStressCombined = stress_combined != null ? clampOrNull(stress_combined, 1, 5) : null;
  const safePopulationComparison = POPULATION_COMPARISONS.includes(population_comparison) ? population_comparison : null;

  const result = await query(
    `INSERT INTO studies
       (user_id, bpm, note, doctor_id, context, stress_self_report, sleep_hours,
        hrv_rmssd_ms, stress_hrv, stress_combined, population_comparison)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    [
      user_id, bpm, note, doctor_id, safeContext, safeStressSelf, safeSleepHours,
      safeHrv, safeStressHrv, safeStressCombined, safePopulationComparison
    ]
  );

  return {
    id: result.insertId, user_id, bpm, note, doctor_id, context: safeContext,
    stress_self_report: safeStressSelf, sleep_hours: safeSleepHours, hrv_rmssd_ms: safeHrv,
    stress_hrv: safeStressHrv, stress_combined: safeStressCombined, population_comparison: safePopulationComparison
  };
}

async function getStudyHistoryForAnalysis(userId) {
  return await query(
    `SELECT bpm, context, stress_self_report, sleep_hours, hrv_rmssd_ms, stress_combined, created_at
     FROM studies WHERE user_id = ? ORDER BY created_at ASC`,
    [userId]
  );
}

async function findOrCreateAnonUser() {
  const rows = await query(`SELECT * FROM users WHERE name = ? AND is_guest = 1 LIMIT 1`, ['anonimo']);
  if (rows && rows[0]) return rows[0];
  // create anon user
  const user = await createUser({ name: 'anonimo', is_guest: true });
  // fetch created user row
  const created = await query(`SELECT * FROM users WHERE id = ? LIMIT 1`, [user.id]);
  return created[0];
}

async function getStudiesForUser(user) {
  if (!user) return [];
  if (user.role === 'admin') {
    return await query(`SELECT s.*, u.name AS patient_name FROM studies s JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC`);
  }
  if (user.role === 'medico') {
    return await query(
      `SELECT s.*, u.name AS patient_name FROM studies s
       JOIN users u ON u.id = s.user_id
       JOIN assignments a ON a.patient_id = u.id AND a.doctor_id = ?
       ORDER BY s.created_at DESC`,
      [user.id]
    );
  }
  return await query(`SELECT s.*, u.name AS patient_name FROM studies s JOIN users u ON u.id = s.user_id WHERE s.user_id = ? ORDER BY s.created_at DESC`, [user.id]);
}

async function findDoctorByEmail(email) {
  if (!email || typeof email !== 'string') return null;
  const rows = await query(`SELECT * FROM users WHERE email = ? AND role = 'medico' LIMIT 1`, [email.toLowerCase()]);
  return rows[0] || null;
}

async function getAllDoctors() {
  return await query(
    `SELECT id, name, email, profile_photo FROM users WHERE role = 'medico' ORDER BY name ASC`
  );
}

async function createRequest({ patient_id, doctor_id }) {
  const existing = await query(
    `SELECT * FROM requests WHERE patient_id = ? AND doctor_id = ? LIMIT 1`,
    [patient_id, doctor_id]
  );
  if (existing.length) {
    return existing[0];
  }
  const result = await query(
    `INSERT INTO requests (patient_id, doctor_id) VALUES (?, ?);`,
    [patient_id, doctor_id]
  );
  const rows = await query(`SELECT * FROM requests WHERE id = ? LIMIT 1`, [result.insertId]);
  return rows[0];
}

async function getRequestsForDoctor(doctor_id) {
  return await query(
    `SELECT r.*, u.name AS patient_name, u.email AS patient_email
     FROM requests r
     JOIN users u ON u.id = r.patient_id
     WHERE r.doctor_id = ?
     ORDER BY r.created_at DESC`,
    [doctor_id]
  );
}

async function getRequestsForPatient(patient_id) {
  return await query(
    `SELECT r.*, u.name AS doctor_name, u.email AS doctor_email
     FROM requests r
     JOIN users u ON u.id = r.doctor_id
     WHERE r.patient_id = ?
     ORDER BY r.created_at DESC`,
    [patient_id]
  );
}

async function respondRequest(requestId, accept) {
  const rows = await query(`SELECT * FROM requests WHERE id = ? LIMIT 1`, [requestId]);
  const request = rows[0];
  if (!request) return null;
  const status = accept ? 'accepted' : 'rejected';
  await query(`UPDATE requests SET status = ? WHERE id = ?`, [status, requestId]);
  if (accept) {
    await query(`INSERT IGNORE INTO assignments (doctor_id, patient_id) VALUES (?, ?)`, [request.doctor_id, request.patient_id]);
  }
  const updated = await query(`SELECT * FROM requests WHERE id = ? LIMIT 1`, [requestId]);
  return updated[0];
}

async function getAssignedPatients(doctor_id) {
  return await query(
    `SELECT
       u.id,
       u.name,
       u.email,
       u.profile_photo,
       u.age,
       u.height_cm,
       u.weight_kg,
       u.sex,
       u.activity_days_per_week,
       u.activity_minutes_per_week,
       u.health_conditions,
       u.medications,
       u.health_notes,
       a.assigned_at,
       c.comment AS doctor_comment,
       c.updated_at AS comment_updated_at,
       COUNT(s.id) AS study_count,
       ROUND(AVG(s.bpm), 1) AS avg_bpm,
       (
         SELECT s2.bpm
         FROM studies s2
         WHERE s2.user_id = u.id
         ORDER BY s2.created_at DESC
         LIMIT 1
       ) AS last_bpm,
       (
         SELECT s3.created_at
         FROM studies s3
         WHERE s3.user_id = u.id
         ORDER BY s3.created_at DESC
         LIMIT 1
       ) AS last_study_at
     FROM users u
     JOIN assignments a ON a.patient_id = u.id
     LEFT JOIN studies s ON s.user_id = u.id
     LEFT JOIN doctor_patient_comments c ON c.patient_id = u.id AND c.doctor_id = a.doctor_id
     WHERE a.doctor_id = ?
     GROUP BY
       u.id,
       u.name,
       u.email,
       u.profile_photo,
       u.age,
       u.height_cm,
       u.weight_kg,
       u.sex,
       u.activity_days_per_week,
       u.activity_minutes_per_week,
       u.health_conditions,
       u.medications,
       u.health_notes,
       a.assigned_at,
       c.comment,
       c.updated_at
     ORDER BY a.assigned_at DESC`,
    [doctor_id]
  );
}

async function isPatientAssignedToDoctor(doctor_id, patient_id) {
  const rows = await query(
    `SELECT id FROM assignments WHERE doctor_id = ? AND patient_id = ? LIMIT 1`,
    [doctor_id, patient_id]
  );
  return rows.length > 0;
}

async function getStudiesForPatientAsDoctor(doctor_id, patient_id) {
  const assigned = await isPatientAssignedToDoctor(doctor_id, patient_id);
  if (!assigned) {
    throw new Error('PATIENT_NOT_ASSIGNED');
  }
  return await query(
    `SELECT * FROM studies WHERE user_id = ? ORDER BY created_at DESC`,
    [patient_id]
  );
}

async function updateDoctorPatientComment({ doctor_id, patient_id, comment }) {
  const assigned = await query(
    `SELECT id FROM assignments WHERE doctor_id = ? AND patient_id = ? LIMIT 1`,
    [doctor_id, patient_id]
  );
  if (!assigned.length) {
    throw new Error('PATIENT_NOT_ASSIGNED');
  }

  await query(
    `INSERT INTO doctor_patient_comments (doctor_id, patient_id, comment)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE comment = VALUES(comment), updated_at = CURRENT_TIMESTAMP`,
    [doctor_id, patient_id, String(comment || '').trim() || null]
  );

  const rows = await query(
    `SELECT * FROM doctor_patient_comments WHERE doctor_id = ? AND patient_id = ? LIMIT 1`,
    [doctor_id, patient_id]
  );
  return rows[0] || null;
}

module.exports = {
  initDatabase,
  createUser,
  findUserByEmail,
  findUserById,
  findUserByToken,
  loginUser,
  updateUserProfile,
  createStudy,
  findOrCreateAnonUser,
  getStudiesForUser,
  getStudyHistoryForAnalysis,
  findDoctorByEmail,
  getAllDoctors,
  createRequest,
  getRequestsForDoctor,
  getRequestsForPatient,
  respondRequest,
  getAssignedPatients,
  updateDoctorPatientComment,
  getStudiesForPatientAsDoctor
};
