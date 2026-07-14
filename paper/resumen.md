# Resumen corto

La frecuencia cardiaca es una variable fisiologica ampliamente utilizada para monitoreo de bienestar, actividad fisica y evaluacion preliminar del estado cardiovascular. Este trabajo presenta un prototipo web para estimar frecuencia cardiaca mediante fotopletismografia basada en camara de smartphone. El sistema captura la variacion temporal del canal rojo cuando el usuario cubre la camara con la yema del dedo, descarta los primeros cinco segundos para estabilizacion, grafica la senal en tiempo real y calcula la frecuencia cardiaca a partir de cinco picos consecutivos con intervalos temporales fisiologicamente plausibles y estables. La arquitectura separa la interfaz web, un servidor Node.js y un modulo de procesamiento en Python con NumPy y SciPy. Se propone una validacion controlada contra un oximetro comercial, registrando error absoluto y porcentual entre ambas mediciones. El prototipo busca ofrecer una alternativa experimental, accesible y de bajo costo para estimacion no invasiva de frecuencia cardiaca, sin pretender sustituir dispositivos medicos certificados. Los resultados documentados de validacion se integraran a partir de nuevas pruebas experimentales realizadas bajo condiciones controladas.

## Palabras clave

fotopletismografia; frecuencia cardiaca; smartphone; procesamiento de senales; salud digital

