# Sistema web para estimacion de frecuencia cardiaca mediante fotopletismografia basada en camara de smartphone

> Version para revision doble ciego: no incluir nombres, correos, agradecimientos, adscripciones ni datos que identifiquen a los autores.

## Resumen

La frecuencia cardiaca es una variable fisiologica de uso frecuente en contextos de monitoreo, actividad fisica, bienestar y evaluacion preliminar del estado cardiovascular. Aunque existen dispositivos comerciales para su medicion, su disponibilidad puede estar limitada por costo, acceso o necesidad de hardware especifico. En este trabajo se presenta el desarrollo de un prototipo web para estimar la frecuencia cardiaca mediante fotopletismografia basada en video, utilizando la camara de un smartphone como sensor optico. El sistema captura la variacion de intensidad del canal rojo mientras el usuario cubre la camara con la yema del dedo, grafica la senal en tiempo real y procesa una ventana movil para detectar picos asociados al pulso. La frecuencia cardiaca se calcula a partir del promedio de los intervalos entre cinco picos consecutivos cuya separacion temporal sea fisiologicamente plausible y estable. La arquitectura propuesta separa la interfaz web, el servidor Node.js y el procesamiento de senal en Python, facilitando la ejecucion multiplataforma y la evolucion del prototipo. Se propone un protocolo de validacion controlada contra un oximetro comercial de referencia, considerando mediciones en reposo, ambiente de iluminacion controlada y registro sistematico de error absoluto y porcentual. Los resultados experimentales documentados se integraran a partir de una nueva campana de medicion, con el objetivo de cuantificar el desempeno del sistema y discutir sus alcances como herramienta no invasiva, experimental y de bajo costo para estimacion de frecuencia cardiaca.

**Palabras clave:** fotopletismografia, frecuencia cardiaca, smartphone, procesamiento de senales, salud digital.

## 1. Introduccion

La frecuencia cardiaca (FC) representa el numero de latidos del corazon por minuto y constituye uno de los indicadores fisiologicos mas empleados para valorar respuesta al esfuerzo, reposo, estres y estado general del sistema cardiovascular. Tradicionalmente, su medicion requiere dispositivos especificos, como monitores cardiacos, oximentros de pulso, bandas toracicas o equipos clinicos. Sin embargo, el incremento en la disponibilidad de smartphones con camaras de alta resolucion ha impulsado el desarrollo de soluciones basadas en procesamiento de imagen y senales opticas.

Una de las tecnicas utilizadas para estimar la FC sin sensores especializados es la fotopletismografia (PPG, por sus siglas en ingles). Esta tecnica se basa en el analisis de variaciones en la luz reflejada o transmitida por el tejido, las cuales se relacionan con cambios volumetricos de sangre durante el ciclo cardiaco. En dispositivos moviles, la camara y el flash pueden emplearse para registrar variaciones de color en la yema del dedo, especialmente en el canal rojo, donde se observan patrones periodicos asociados al pulso.

El presente trabajo describe el desarrollo de un prototipo web capaz de capturar una senal PPG aproximada mediante la camara de un smartphone, graficarla en tiempo real y estimar la FC a partir de deteccion de picos estables. A diferencia de una aplicacion nativa, el enfoque web facilita despliegue, portabilidad y acceso desde distintos dispositivos, aunque impone restricciones importantes de seguridad del navegador, como el requerimiento de HTTPS para el uso de camara fuera de `localhost`.

El objetivo principal es desarrollar y documentar un sistema experimental de estimacion de FC mediante camara, asi como establecer un protocolo reproducible para su validacion contra un oximetro comercial.

## 2. Objetivos

### Objetivo general

Desarrollar un prototipo web para estimar frecuencia cardiaca mediante fotopletismografia basada en camara de smartphone, con visualizacion de senal en tiempo real y calculo continuo de FC.

### Objetivos especificos

- Implementar un modulo de captura de video desde navegador web usando la camara del dispositivo.
- Extraer una senal temporal a partir del promedio del canal rojo de cada cuadro capturado.
- Procesar la senal mediante normalizacion, filtrado pasabanda y deteccion de picos.
- Calcular la FC usando intervalos temporales entre picos consecutivos estables.
- Visualizar la senal PPG en tiempo real mediante una ventana movil.
- Disenar un protocolo de validacion contra un oximetro comercial de referencia.
- Cuantificar el error absoluto y porcentual del prototipo con respecto al dispositivo de referencia.

## 3. Materiales y metodos

### 3.1 Diseno general del sistema

El sistema se implemento como una aplicacion web compuesta por tres capas:

1. **Interfaz de usuario:** desarrollada con HTML, CSS y JavaScript. Permite iniciar la medicion, solicitar acceso a la camara, mostrar instrucciones, graficar la senal en tiempo real y presentar la FC estimada.
2. **Servidor local:** implementado en Node.js. Sirve los archivos estaticos y expone endpoints HTTP para procesar la senal capturada.
3. **Procesamiento de senal:** implementado en Python usando NumPy y SciPy. Recibe una secuencia de valores del canal rojo, filtra la senal, detecta picos y calcula la FC.

La separacion entre servidor y procesamiento permite mantener el frontend ligero y delegar operaciones numericas a un entorno cientifico.

### 3.2 Captura de senal PPG

Durante la medicion, el usuario cubre la camara trasera con la yema del dedo. El navegador obtiene acceso al flujo de video y cada cuadro se dibuja sobre un canvas oculto de baja resolucion. Posteriormente, se calcula el promedio del canal rojo en todos los pixeles del cuadro:

```text
R_promedio(t) = (1 / N) * sum(R_i(t))
```

donde `N` representa el numero de pixeles analizados y `R_i(t)` la intensidad roja del pixel `i` en el instante `t`.

Los primeros cinco segundos de captura se descartan para permitir estabilizacion de posicion del dedo, exposicion de camara y condiciones de iluminacion. Despues de esta fase, la senal se almacena en una ventana movil de hasta veinte segundos para procesamiento y se grafica en tiempo real usando los ultimos diez segundos.

### 3.3 Procesamiento de senal

La senal recibida se convierte a un arreglo numerico y se normaliza usando percentiles 5 y 95 para reducir el efecto de valores extremos:

```text
S_norm = clip((S - P5) / (P95 - P5), 0, 1)
```

Posteriormente, se aplica un filtro pasabanda Butterworth de cuarto orden con frecuencias de corte de 0.67 Hz a 3.0 Hz, rango equivalente aproximado de 40 a 180 latidos por minuto. Este intervalo cubre valores fisiologicos razonables para reposo y elevaciones moderadas de FC.

### 3.4 Deteccion de picos y calculo de FC

La deteccion de picos se realiza sobre la senal filtrada considerando una distancia minima entre picos de aproximadamente 0.33 segundos. Esta condicion evita contar multiples maximos locales dentro de un mismo ciclo cardiaco.

El sistema no calcula la FC con cualquier conjunto de picos. Primero busca una ventana de cinco picos consecutivos. A partir de esos cinco picos se obtienen cuatro intervalos RR:

```text
RR_i = (pico_i+1 - pico_i) / FPS
```

La ventana se acepta como estable si:

- La mediana de los intervalos RR esta entre 0.33 s y 1.5 s.
- La variacion relativa de los intervalos es menor al 15%.

Cuando se cumplen estas condiciones, la FC se calcula como:

```text
FC = 60 / promedio(RR)
```

El valor se actualiza de manera continua mientras el usuario mantiene la medicion activa.

### 3.5 Interfaz y visualizacion

La interfaz muestra:

- vista previa de camara;
- grafica de senal PPG en tiempo real;
- contador de picos estables;
- valor de FC estimado;
- estado de la medicion;
- boton para detener la medicion cuando el usuario lo decida.

La medicion no se detiene automaticamente al detectar cinco picos; dicho evento solo habilita la actualizacion de la FC. La captura continua hasta que el usuario presiona el boton de detener.

## 4. Protocolo experimental propuesto

Para validar el sistema se realizara una comparacion contra un oximetro comercial de referencia. Las mediciones se llevaran a cabo en ambiente controlado, con participantes en reposo y bajo condiciones similares de iluminacion.

Cada medicion se registrara de la siguiente forma:

- participante anonimizado;
- dispositivo movil utilizado;
- navegador;
- modelo de oximetro;
- valor de FC reportado por oximetro;
- valor de FC reportado por el prototipo;
- error absoluto;
- error porcentual;
- observaciones de calidad de senal.

El error absoluto se calculara como:

```text
Error absoluto = |FC_app - FC_oximetro|
```

El error porcentual se calculara como:

```text
Error porcentual = (|FC_app - FC_oximetro| / FC_oximetro) * 100
```

## 5. Resultados

> Pendiente de completar con datos documentados de la nueva campana experimental.

En pruebas exploratorias iniciales, el prototipo mostro un comportamiento consistente respecto a un oximetro comercial, con diferencias observadas aproximadas dentro de un margen cercano al 2%. Sin embargo, dichas observaciones no fueron registradas bajo un protocolo formal, por lo que no se consideran resultados concluyentes dentro de este manuscrito. La validacion formal se realizara mediante mediciones documentadas siguiendo el protocolo descrito.

Cuando se complete la toma de datos, esta seccion debera incluir:

- numero total de participantes o mediciones;
- promedio de FC por oximetro;
- promedio de FC por prototipo;
- error absoluto medio;
- error porcentual medio;
- desviacion estandar;
- valor minimo y maximo de error;
- grafica de dispersion o tabla comparativa.

Texto sugerido para reemplazar este bloque:

> Se realizaron N mediciones en condiciones controladas. La FC medida por el oximetro presento un promedio de X BPM, mientras que el prototipo registro un promedio de Y BPM. El error absoluto medio fue de Z BPM y el error porcentual medio fue de W%. Estos resultados sugieren que el sistema puede estimar la FC con una precision preliminar aceptable bajo condiciones controladas, aunque su desempeno depende de la correcta colocacion del dedo, estabilidad del dispositivo e iluminacion.

## 6. Discusion

El prototipo demuestra la viabilidad de usar la camara de un smartphone como sensor optico para estimar FC mediante PPG. La deteccion de picos basada en intervalos RR estables reduce la probabilidad de reportar valores generados por ruido, movimiento o mala colocacion del dedo. Asimismo, la exclusion de los primeros cinco segundos permite que la senal se estabilice antes de iniciar el analisis formal.

Entre las ventajas del sistema se encuentran su bajo costo, portabilidad y ausencia de hardware adicional. Al estar implementado como aplicacion web, puede ejecutarse en distintos dispositivos sin instalacion nativa. Sin embargo, esta decision tambien introduce limitaciones, especialmente la necesidad de ejecutar la aplicacion en `localhost` o HTTPS para habilitar acceso a la camara.

Las principales fuentes de error esperadas incluyen movimiento del dedo, variacion de presion sobre la camara, iluminacion ambiental, diferencias entre sensores de camara, control automatico de exposicion y disponibilidad del flash. Por ello, la validacion experimental debe realizarse bajo condiciones controladas y no debe interpretarse como equivalencia clinica con dispositivos certificados.

## 7. Conclusiones

Se desarrollo un prototipo web para estimacion de frecuencia cardiaca mediante fotopletismografia basada en camara de smartphone. El sistema captura la variacion del canal rojo, grafica la senal en tiempo real y calcula la FC mediante deteccion de cinco picos consecutivos con intervalos RR estables. La arquitectura modular permite separar interfaz, servidor y procesamiento numerico, facilitando mantenimiento y futuras mejoras.

El trabajo constituye una aproximacion experimental de bajo costo para monitoreo no invasivo de FC. Como trabajo futuro, se contempla ampliar la validacion con mayor numero de participantes, comparar distintos modelos de smartphone, evaluar desempeno bajo diferentes condiciones de iluminacion e incorporar criterios adicionales de calidad de senal.

## 8. Limitaciones

- El prototipo no es un dispositivo medico certificado.
- No debe utilizarse para diagnostico, tratamiento ni toma de decisiones clinicas.
- La precision puede variar entre dispositivos moviles.
- La medicion requiere estabilidad del dedo y condiciones controladas.
- La camara web desde navegador requiere origen seguro para funcionar en dispositivos remotos.

## 9. Referencias preliminares

> Sustituir o complementar con referencias en el formato requerido por la plantilla oficial.

1. Allen, J. (2007). Photoplethysmography and its application in clinical physiological measurement. *Physiological Measurement*, 28(3), R1-R39.
2. Poh, M. Z., McDuff, D. J., & Picard, R. W. (2011). Advancements in noncontact, multiparameter physiological measurements using a webcam. *IEEE Transactions on Biomedical Engineering*, 58(1), 7-11.
3. Verkruysse, W., Svaasand, L. O., & Nelson, J. S. (2008). Remote plethysmographic imaging using ambient light. *Optics Express*, 16(26), 21434-21445.
4. Jonathan, E., & Leahy, M. J. (2010). Investigating a smartphone imaging unit for photoplethysmography. *Physiological Measurement*, 31(11), N79-N83.

