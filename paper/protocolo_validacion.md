# Protocolo de validacion con oximetro

## Objetivo

Evaluar la concordancia preliminar entre la frecuencia cardiaca estimada por el prototipo web y la frecuencia cardiaca reportada por un oximetro comercial de referencia.

## Diseno

Estudio experimental controlado, no clinico, con mediciones repetidas en reposo.

## Advertencia

Este protocolo no valida el sistema como dispositivo medico. Su objetivo es evaluar el desempeno tecnico preliminar del prototipo bajo condiciones controladas.

## Materiales

- Smartphone con camara trasera funcional.
- Navegador compatible con acceso a camara.
- Servidor local o HTTPS para ejecutar la aplicacion.
- Oximetro comercial de referencia.
- Mesa o soporte para estabilizar el dispositivo.
- Formato de captura de datos: `paper/tabla_resultados.csv`.

## Condiciones de prueba

- Participante sentado.
- Reposo minimo de 3 minutos antes de la medicion.
- Mano relajada.
- Ambiente con iluminacion constante.
- Evitar luz solar directa sobre la camara.
- No hablar ni moverse durante la medicion.
- Usar el mismo dedo para todas las repeticiones cuando sea posible.

## Procedimiento

1. Registrar fecha, hora, dispositivo, navegador y modelo de oximetro.
2. Asignar un ID anonimo al participante o prueba.
3. Colocar el oximetro y esperar a que estabilice lectura.
4. Abrir la aplicacion web.
5. Iniciar medicion en la app.
6. Durante los primeros 5 segundos, no registrar resultado porque la app estabiliza la senal.
7. Mantener el dedo cubriendo camara y flash hasta que la app muestre FC estable.
8. Esperar al menos 5 segundos despues del primer valor estable.
9. Registrar FC del oximetro y FC de la app en el mismo momento.
10. Detener medicion.
11. Repetir el procedimiento segun el numero de muestras definidas.

## Tamano sugerido de muestra

Minimo recomendable:

- 10 participantes con 3 repeticiones cada uno, o
- 1 a 5 participantes con al menos 20 a 30 mediciones repetidas si no hay acceso a mas voluntarios.

Para congreso, si el tiempo es limitado, es aceptable reportar una validacion preliminar siempre que se indique claramente el alcance.

## Variables a registrar

- ID anonimo.
- Edad o rango de edad, si se decide incluir.
- Dispositivo movil.
- Navegador.
- Oximetro.
- FC oximetro.
- FC app.
- Error absoluto.
- Error porcentual.
- Observaciones.

## Criterios de exclusion de mediciones

Excluir una medicion si:

- el usuario mueve el dedo durante la captura;
- la app no detecta 5 picos estables;
- el oximetro no estabiliza lectura;
- hay interrupciones de camara o navegador;
- se observa perdida clara de contacto con la camara.

Toda exclusion debe anotarse en observaciones.

## Calculo de metricas

Error absoluto:

```text
EA = |FC_app - FC_oximetro|
```

Error porcentual:

```text
EP = (EA / FC_oximetro) * 100
```

Metricas finales:

- media de error absoluto;
- desviacion estandar del error absoluto;
- media de error porcentual;
- desviacion estandar del error porcentual;
- error minimo;
- error maximo.

## Evidencia recomendada

Para respaldar que las pruebas se realizaron:

- conservar CSV original;
- capturar pantalla de la app en algunas mediciones;
- fotografiar o anotar lectura del oximetro;
- registrar fecha y hora;
- conservar version del codigo usada;
- describir dispositivo y navegador;
- documentar condiciones ambientales.

## Consentimiento

Si se realizan pruebas con otras personas, solicitar consentimiento verbal o escrito. No registrar nombres completos, datos sensibles ni imagenes del rostro. Usar IDs anonimos.

