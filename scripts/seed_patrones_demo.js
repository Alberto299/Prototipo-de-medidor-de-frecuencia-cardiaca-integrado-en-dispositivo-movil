// Seed de demostracion: crea (o reutiliza) un paciente de prueba y le agrega
// 15 mediciones sinteticas en dos perfiles claramente distintos, para poder
// ver la deteccion de "patrones personales" (k-means) funcionando en la
// vista de medico y en el perfil del paciente.
//
// Uso:
//   node scripts/seed_patrones_demo.js
//
// Requiere que MySQL este corriendo y accesible con las credenciales de tu
// archivo .env (el mismo que usa "npm start").

require('dotenv').config();

const {
  initDatabase,
  createUser,
  findUserByEmail,
  updateUserProfile,
  createStudy,
  getStudyHistoryForAnalysis
} = require('../src/db');

const referencia = require('../python/referencia_poblacional.json');

const DEMO_EMAIL = 'demo.patrones@avresolutions.test';
const DEMO_PASSWORD = 'Demo12345';
const DEMO_NAME = 'Paciente Demo Patrones';
const DEMO_AGE = 30; // cae en el rango de edad 25-34

function rangoEdad(edad) {
  if (edad <= 25) return '<25';
  if (edad <= 35) return '25-34';
  if (edad <= 45) return '35-44';
  if (edad <= 55) return '45-54';
  return '55+';
}

function clasificarVsPoblacion(bpm, categoria, edad) {
  const rango = rangoEdad(edad);
  const datos = referencia[categoria]?.[rango];
  if (!datos) return null;
  if (bpm < datos.p10) return 'baja';
  if (bpm > datos.p90) return 'alta';
  return 'normal';
}

// Perfil A: dias calmos -> FC baja/normal, poco estres, buen sueño, HRV alto
// Perfil B: dias estresados -> FC alta, mucho estres, poco sueño, HRV bajo
const MEDICIONES = [
  { bpm: 66, stress: 1, sleep: 8.0, hrv: 58 },
  { bpm: 68, stress: 2, sleep: 7.8, hrv: 55 },
  { bpm: 70, stress: 1, sleep: 8.5, hrv: 60 },
  { bpm: 67, stress: 2, sleep: 7.5, hrv: 52 },
  { bpm: 71, stress: 1, sleep: 8.2, hrv: 57 },
  { bpm: 69, stress: 2, sleep: 7.9, hrv: 54 },
  { bpm: 65, stress: 1, sleep: 8.4, hrv: 59 },
  { bpm: 72, stress: 2, sleep: 7.6, hrv: 53 },
  { bpm: 101, stress: 5, sleep: 4.8, hrv: 22 },
  { bpm: 105, stress: 4, sleep: 5.2, hrv: 25 },
  { bpm: 99, stress: 5, sleep: 4.5, hrv: 20 },
  { bpm: 103, stress: 4, sleep: 5.0, hrv: 24 },
  { bpm: 108, stress: 5, sleep: 4.6, hrv: 19 },
  { bpm: 100, stress: 4, sleep: 5.4, hrv: 26 },
  { bpm: 104, stress: 5, sleep: 4.9, hrv: 21 }
];

async function main() {
  await initDatabase();

  let user = await findUserByEmail(DEMO_EMAIL);
  if (!user) {
    user = await createUser({
      name: DEMO_NAME,
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      role: 'paciente'
    });
    console.log(`Paciente demo creado: ${user.email} (password: ${DEMO_PASSWORD})`);
  } else {
    console.log(`Paciente demo ya existia: ${user.email}`);
  }

  await updateUserProfile(user.id, { age: DEMO_AGE });

  const categoria = 'reposo';
  for (const m of MEDICIONES) {
    const comparacion = clasificarVsPoblacion(m.bpm, categoria, DEMO_AGE);
    await createStudy({
      user_id: user.id,
      bpm: m.bpm,
      context: categoria,
      stress_self_report: m.stress,
      sleep_hours: m.sleep,
      hrv_rmssd_ms: m.hrv,
      stress_hrv: null,
      stress_combined: m.stress,
      population_comparison: comparacion
    });
  }
  console.log(`${MEDICIONES.length} mediciones insertadas para ${DEMO_EMAIL}.`);

  const historial = await getStudyHistoryForAnalysis(user.id);
  console.log(`\nHistorial guardado (${historial.length} filas). Revisa los patrones en:`);
  console.log(`  - Perfil del paciente: inicia sesion como ${DEMO_EMAIL} / ${DEMO_PASSWORD} y entra a tu perfil.`);
  console.log(`  - Vista de medico: conecta este paciente a una cuenta de medico y abre su detalle.`);

  process.exit(0);
}

main().catch((error) => {
  console.error('Error al sembrar datos de demo:', error);
  process.exit(1);
});
