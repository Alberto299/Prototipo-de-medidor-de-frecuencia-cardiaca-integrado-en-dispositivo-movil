# Guia para convertir las pruebas en resultados del paper

## Despues de llenar `tabla_resultados.csv`

1. Verifica que no haya celdas vacias en:
   - `fc_oximetro_bpm`
   - `fc_app_bpm`
   - `error_absoluto_bpm`
   - `error_porcentual`

2. Calcula:
   - numero de muestras validas;
   - promedio de FC por oximetro;
   - promedio de FC por app;
   - error absoluto medio;
   - error porcentual medio;
   - desviacion estandar;
   - error minimo;
   - error maximo.

3. Sustituye la seccion `Resultados` en `borrador_articulo.md`.

## Texto base para resultados

```text
Se realizaron N mediciones validas bajo condiciones controladas. La frecuencia cardiaca registrada por el oximetro tuvo un promedio de X BPM, mientras que el prototipo registro un promedio de Y BPM. El error absoluto medio fue de Z BPM, con una desviacion estandar de S BPM. El error porcentual medio fue de W%, con valores entre A% y B%. Estos resultados sugieren que el prototipo puede estimar la frecuencia cardiaca con desempeno preliminar aceptable bajo condiciones controladas.
```

## Texto base para discusion

```text
La diferencia observada entre el prototipo y el oximetro puede atribuirse a factores como presion del dedo sobre la camara, estabilidad del dispositivo, control automatico de exposicion, variaciones de iluminacion y diferencias en el principio de medicion entre ambos sistemas. Aun con estas limitaciones, el uso de ventanas de cinco picos estables redujo lecturas espurias y permitio obtener mediciones consistentes en reposo.
```

## Como reportar pruebas previas no documentadas

No escribir:

```text
Se comprobo que el sistema tiene error menor a 2%.
```

Mejor escribir:

```text
Durante pruebas exploratorias iniciales se observaron diferencias aproximadas cercanas al 2% respecto a un oximetro comercial. No obstante, al no haberse documentado bajo un protocolo formal, dichas observaciones se consideran solo antecedentes internos y no se reportan como resultados experimentales concluyentes.
```

