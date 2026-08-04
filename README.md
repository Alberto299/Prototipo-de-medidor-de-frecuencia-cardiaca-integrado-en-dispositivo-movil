# AVResolutions Heart Rate

Plataforma web para estimar la frecuencia cardiaca (FC) mediante fotopletismografia (PPG) usando la camara de un smartphone, alojada en la nube y sin instalacion: el usuario abre el navegador, cubre la camara con el dedo y obtiene su FC en tiempo real. Ademas de la medicion, el sistema ofrece cuentas de usuario, comparacion contra una referencia poblacional, estimacion de estres por variabilidad cardiaca (HRV), deteccion de patrones personales por agrupamiento no supervisado, y un modulo de telecardiologia para que medicos autorizados den seguimiento a sus pacientes.

## Como funciona la medicion

Los primeros segundos de captura se ignoran para estabilizar la senal; despues se grafica en tiempo real y la FC se actualiza continuamente conforme se detectan picos estables en el canal rojo del video. El usuario decide cuando detener la medicion. En Android se intenta activar el flash con varios reintentos; si el navegador no permite torch, la interfaz guia al usuario para continuar con luz externa.

## Funcionalidades principales

- **Medicion PPG en tiempo real**: captura de video, extraccion del canal rojo, filtrado y deteccion de picos (`python/heart_rate.py`), con calculo de HRV (RMSSD) ademas de la FC.
- **Cuentas y roles**: registro/login con contrasena (hash + salt por usuario), tres roles (`paciente`, `medico`, `admin`). El alta de medico/admin requiere un codigo de registro (ver **Variables de entorno**).
- **Perfil de usuario**: edad, sexo, altura, peso, actividad fisica semanal, condiciones de salud, medicamentos y foto de perfil (validada como imagen real antes de aceptarla).
- **Referencia poblacional**: cada medicion se compara contra percentiles (p10/p50/p90) de FC por categoria de actividad y rango de edad, calculados offline a partir de un dataset publico (Apple Watch / Fitbit) y guardados en `python/referencia_poblacional.json`. El backend consulta esa tabla en cada medicion, sin reentrenar nada en produccion.
- **Estimacion de estres**: combina la HRV medida con el autorreporte de estres del usuario para dar una lectura de estres combinada.
- **Patrones personales (IA)**: a partir de 15 mediciones guardadas, `python/analisis_medicion.py` agrupa el historial del usuario con k-means (implementado en NumPy puro, sin pandas/scikit-learn) y genera un comentario automatico en lenguaje natural por cada patron, enriquecido con los datos del perfil.
- **Telecardiologia**: los medicos autorizados tienen una vista propia (navegacion estilo Instagram) con el feed de pacientes que ya tienen estudios sin comentar, pueden revisar el historial y los patrones de cada paciente, registrar observaciones clinicas y buscar pacientes por nombre.
- **Solicitudes medico-paciente**: un paciente puede solicitar seguimiento de un medico; el medico acepta/rechaza la solicitud antes de tener acceso al historial.

## Estructura

- `public/index.html`: vista de paciente (medicion, historial, patrones personales).
- `public/doctor.html`: vista de medico (feed de pacientes, busqueda, comentarios clinicos).
- `public/login.html`, `public/register.html`, `public/forgot-password.html`, `public/reset-password.html`: flujo de autenticacion.
- `public/profile.html`: perfil de usuario.
- `public/css/styles.css`: estilos de toda la aplicacion.
- `public/js/app.js`: captura de camara, control de UI y llamadas al API (vista paciente).
- `public/js/doctor.js`: feed y panel del medico.
- `public/js/auth.js`: login, registro y recuperacion de contrasena.
- `public/js/profile.js`: edicion de perfil y foto.
- `src/server.js`: servidor Node.js (HTTP nativo, sin framework) y endpoints de la API.
- `src/db.js`: conexion MySQL, esquema de tablas y logica de usuarios/estudios/solicitudes.
- `python/heart_rate.py`: procesamiento PPG (FC + HRV) con NumPy/SciPy.
- `python/analisis_medicion.py`: comparacion poblacional, estres y patrones personales (k-means).
- `python/referencia_poblacional.json`: tabla de percentiles poblacionales de FC, entrenada offline.
- `scripts/seed_patrones_demo.js`: script para poblar datos de demostracion.
- `paper/`: borrador y notas del articulo academico (CoNMICyT 2026) sobre el sistema.

## Ejecutar en local

```bash
npm install
pip install -r requirements.txt
npm start
```

Luego abre `http://localhost:3000`.

## Variables de entorno (`.env`)

| Variable | Descripcion |
|---|---|
| `PORT` | Puerto del servidor (default `3000`). |
| `HOST` | Host de escucha (default `0.0.0.0`). |
| `PYTHON` | Comando de Python a invocar para los scripts (default `python`). |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` | Conexion a la base de datos MySQL. |
| `MEDICO_CODE`, `ADMIN_CODE` | Codigos requeridos para registrarse como medico o admin. Si no se definen, el servidor genera uno temporal en cada arranque y lo imprime en consola (util para pruebas, no para produccion). |

## Camara en red local

La camara del navegador requiere un origen seguro:

- En la misma computadora funciona con `http://localhost:3000`.
- Desde otro dispositivo en la red, `http://IP-DE-TU-PC:3000` puede abrir la pagina, pero el navegador bloqueara la camara por no ser HTTPS.

Opciones para probar desde celular u otra computadora:

1. Servir la app con HTTPS usando un certificado local confiable.
2. Usar un tunel HTTPS temporal, por ejemplo ngrok o Cloudflare Tunnel.
3. En Chrome/Android para pruebas, habilitar la bandera `Insecure origins treated as secure` y agregar `http://IP-DE-TU-PC:3000`.

Para una demo real, usa HTTPS. Es una restriccion del navegador, no del codigo de la app.

## Estado del proyecto

Implementado y funcional: medicion PPG con HRV, cuentas con roles, referencia poblacional, estres combinado, patrones personales por k-means con comentarios automaticos, vista de medico con feed y comentarios clinicos, sistema de solicitudes medico-paciente, perfil con foto.

Pendiente / conocido:

- El flujo de "olvide mi contrasena" tiene la interfaz lista (`forgot-password.html`, `reset-password.html`) pero el backend (`/api/forgot-password`, `/api/reset-password`) aun no esta implementado en `src/server.js`.
- La validacion cuantitativa formal contra un oximetro comercial esta disenada (ver `paper/protocolo_validacion.md`) pero la campana de mediciones documentadas todavia no se ha completado; los resultados preliminares no son concluyentes.
- El modulo de patrones personales se reentrena manualmente offline; como trabajo futuro se contempla un modelo de aprendizaje automatico supervisado sobre el historial acumulado de todos los usuarios.
