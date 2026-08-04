"""
================================================================================
ANALISIS DE MEDICION — comparacion poblacional + estres + patrones personales
================================================================================

Puente invocado por src/server.js (mismo patron que heart_rate.py: recibe un
JSON por stdin, imprime un JSON por stdout). No usa SQLite ni guarda nada por
su cuenta: Node/MySQL es la unica fuente de verdad. Este script solo calcula.

Dos acciones (primer argv):

  evaluar   -> payload: { fc_bpm, categoria, edad, nivel_estres_auto,
                           hrv_rmssd_ms, horas_sueno, historial: [...],
                           perfil: {...} }
               historial = mediciones PREVIAS del usuario (sin incluir esta),
               cada una como { bpm, context, stress_self_report,
               hrv_rmssd_ms, sleep_hours }.
               perfil (opcional) = datos del perfil del usuario, si los
               registro: { edad, sexo, altura_cm, peso_kg,
               dias_actividad_semana, minutos_actividad_semana,
               condiciones_salud, medicamentos }. Se usa para enriquecer las
               recomendaciones y los comentarios de cada patron personal.
               Devuelve comparacion contra poblacion (Modulo 1, JSON estatico
               entrenado offline), estres HRV vs el propio baseline del
               usuario, estres combinado, patrones personales (si ya hay 15+
               mediciones) y recomendaciones en texto.

  patrones  -> payload: { historial: [...], perfil: {...} }  (aqui el
               historial SI incluye todas las mediciones, no hay "punto
               nuevo")
               Devuelve solo comparacion_personal, para refrescar la vista
               sin necesidad de una medicion nueva.

Nota de implementacion: el modulo original (historial_personal.py) usaba
pandas + scikit-learn (KMeans). Aqui se reimplemento con NumPy puro (que ya
es dependencia del proyecto para heart_rate.py) para no agregar pandas ni
scikit-learn como dependencias nuevas — el volumen de datos por usuario es
chico (decenas de filas), asi que no hace falta esa maquinaria.
================================================================================
"""

import json
import sys
from pathlib import Path
from typing import Any, Optional

import numpy as np

REFERENCIA_PATH = Path(__file__).parent / "referencia_poblacional.json"

BINS_EDAD_LABELS = ["<25", "25-34", "35-44", "45-54", "55+"]

ETIQUETAS_CATEGORIA = {
    "reposo": "reposo",
    "actividad_cotidiana": "actividad cotidiana",
    "actividad_fisica_intensa": "actividad física",
}

MIN_PUNTOS_HRV_BASELINE = 5
MIN_MEDICIONES_PARA_PATRONES = 15


# ==============================================================================
# 1. REFERENCIA POBLACIONAL (Modulo 1 — JSON entrenado offline, ver
#    referencia_poblacional.json en esta misma carpeta)
# ==============================================================================

def rango_edad(edad: Optional[float]) -> Optional[str]:
    if edad is None:
        return None
    edad = float(edad)
    if edad <= 25:
        return "<25"
    if edad <= 35:
        return "25-34"
    if edad <= 45:
        return "35-44"
    if edad <= 55:
        return "45-54"
    return "55+"


def cargar_referencia() -> dict:
    with open(REFERENCIA_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def clasificar_vs_poblacion(fc_bpm: float, categoria: str, edad: Optional[float], referencia: dict) -> str:
    rango = rango_edad(edad)
    if rango is None:
        return "sin_referencia"
    datos = referencia.get(categoria, {}).get(rango)
    if datos is None:
        return "sin_referencia"
    if fc_bpm < datos["p10"]:
        return "baja"
    if fc_bpm > datos["p90"]:
        return "alta"
    return "normal"


# ==============================================================================
# 2. ESTRES — HRV (contra el propio baseline del usuario) + autorreporte
# ==============================================================================

def calcular_estres_hrv(hrv_actual: Optional[float], historial_hrv_reposo: list) -> Optional[float]:
    if hrv_actual is None:
        return None
    valores_previos = [v for v in historial_hrv_reposo if v is not None]
    if len(valores_previos) < MIN_PUNTOS_HRV_BASELINE:
        return None
    percentil = sum(1 for v in valores_previos if v < hrv_actual) / len(valores_previos)
    nivel = 5 - percentil * 4
    return round(float(np.clip(nivel, 1, 5)), 1)


def combinar_estres(nivel_auto: Optional[float], nivel_hrv: Optional[float]) -> Optional[float]:
    valores = [v for v in [nivel_auto, nivel_hrv] if v is not None]
    if not valores:
        return None
    return round(sum(valores) / len(valores), 1)


# ==============================================================================
# 3. PATRONES PERSONALES — k-means chico, implementado a mano con NumPy
# ==============================================================================

def _kmeans(X: np.ndarray, k: int, n_iter: int = 100, seed: int = 42) -> np.ndarray:
    n = X.shape[0]
    rng = np.random.default_rng(seed)
    idx = rng.choice(n, size=k, replace=False)
    centroids = X[idx].copy()
    labels = np.full(n, -1)

    for _ in range(n_iter):
        dists = np.linalg.norm(X[:, None, :] - centroids[None, :, :], axis=2)
        new_labels = np.argmin(dists, axis=1)
        if np.array_equal(new_labels, labels):
            break
        labels = new_labels
        for c in range(k):
            mask = labels == c
            if mask.any():
                centroids[c] = X[mask].mean(axis=0)

    return labels


def detectar_patrones_personales(historial: list):
    """
    Agrupa las mediciones propias del usuario en perfiles (ej. "dias de FC
    alta + estres alto" vs "dias normales"), usando solo las columnas con
    suficiente dato disponible.
    """
    cols_candidatas = ["bpm", "stress_combined", "sleep_hours"]
    n = len(historial)
    cols = [
        c for c in cols_candidatas
        if sum(1 for row in historial if row.get(c) is not None) >= MIN_MEDICIONES_PARA_PATRONES
    ]

    if "bpm" not in cols or n < MIN_MEDICIONES_PARA_PATRONES:
        return None, cols

    medianas = {}
    for c in cols:
        valores = [row[c] for row in historial if row.get(c) is not None]
        medianas[c] = float(np.median(valores))

    data = [[row.get(c) if row.get(c) is not None else medianas[c] for c in cols] for row in historial]
    X = np.array(data, dtype=float)

    media = X.mean(axis=0)
    desv = X.std(axis=0)
    desv[desv == 0] = 1.0
    X_escalada = (X - media) / desv

    k = min(3, max(2, n // 10))
    labels = _kmeans(X_escalada, k)
    return labels, cols


def _promedio_global(historial: list) -> dict:
    promedio = {}
    for col in ["bpm", "stress_combined", "sleep_hours"]:
        valores = [row.get(col) for row in historial if row.get(col) is not None]
        if valores:
            promedio[col] = float(np.mean(valores))
    return promedio


def describir_patron(cluster: dict, promedio_global: dict, perfil: Optional[dict] = None) -> str:
    """
    Genera una explicacion en lenguaje natural de que representa un patron
    (cluster), comparando sus promedios contra el promedio global del propio
    usuario (no contra la poblacion). Si hay datos de perfil disponibles
    (actividad, condiciones de salud, etc.), agrega una linea de contexto
    adicional cuando el patron luce mas exigente para el cuerpo.
    """
    rasgos = []
    es_exigente = False

    bpm = cluster.get("bpm")
    bpm_ref = promedio_global.get("bpm")
    if bpm is not None and bpm_ref is not None:
        diff = bpm - bpm_ref
        if diff > 3:
            rasgos.append("FC más alta que tu promedio habitual")
            es_exigente = True
        elif diff < -3:
            rasgos.append("FC más baja que tu promedio habitual")

    estres = cluster.get("stress_combined")
    estres_ref = promedio_global.get("stress_combined")
    if estres is not None and estres_ref is not None:
        diff = estres - estres_ref
        if diff > 0.4:
            rasgos.append("niveles de estrés más altos")
            es_exigente = True
        elif diff < -0.4:
            rasgos.append("niveles de estrés más bajos")

    sueno = cluster.get("sleep_hours")
    sueno_ref = promedio_global.get("sleep_hours")
    if sueno is not None and sueno_ref is not None:
        diff = sueno - sueno_ref
        if diff < -0.5:
            rasgos.append("menos horas de sueño")
            es_exigente = True
        elif diff > 0.5:
            rasgos.append("más horas de sueño")

    if not rasgos:
        base = "Días similares a tu promedio habitual, sin un rasgo claramente distinto."
    else:
        base = f"Días con {', '.join(rasgos)}."

    extra = []
    if es_exigente and perfil:
        condiciones = perfil.get("condiciones_salud")
        medicamentos = perfil.get("medicamentos")
        dias_actividad = perfil.get("dias_actividad_semana")
        if condiciones:
            extra.append(
                f"Como reportas la condición de salud \"{condiciones}\", vale la pena compartir "
                f"este patrón con tu médico si se repite seguido."
            )
        if medicamentos:
            extra.append(
                f"Recuerda que tomas {medicamentos}; coméntalo con quien te los recetó si notas "
                f"este patrón con frecuencia."
            )
        if dias_actividad is not None and dias_actividad >= 3:
            extra.append(
                "Ya que entrenas con regularidad, cuidar la recuperación (sueño, respiración, "
                "pausas activas) puede ayudarte en estos días."
            )

    return base + (" " + " ".join(extra) if extra else "")


def resumir_patrones_personales(historial: list, labels: np.ndarray, cols: list, perfil: Optional[dict] = None) -> dict:
    promedio_global = _promedio_global(historial)
    resumen = {}
    for cluster_id in sorted(set(int(l) for l in labels)):
        idxs = [i for i, l in enumerate(labels) if int(l) == cluster_id]
        entrada = {}
        for col in set(cols) | {"bpm"}:
            valores = [historial[i][col] for i in idxs if historial[i].get(col) is not None]
            entrada[col] = round(float(np.mean(valores)), 1) if valores else None
        entrada["n_mediciones"] = len(idxs)
        entrada["comentario"] = describir_patron(entrada, promedio_global, perfil)
        resumen[str(cluster_id)] = entrada
    return resumen


def calcular_patrones(historial: list, perfil: Optional[dict] = None):
    n = len(historial)
    if n < MIN_MEDICIONES_PARA_PATRONES:
        return f"faltan {MIN_MEDICIONES_PARA_PATRONES - n} mediciones para detectar patrones personales"

    labels, cols = detectar_patrones_personales(historial)
    if labels is None:
        return f"faltan {MIN_MEDICIONES_PARA_PATRONES - n} mediciones para detectar patrones personales"

    resumen = resumir_patrones_personales(historial, labels, cols, perfil)
    patron_actual = int(labels[-1])
    return {"patron_actual": patron_actual, "resumen_patrones": resumen}


# ==============================================================================
# 4. EVALUACION DE UNA MEDICION NUEVA
# ==============================================================================

def evaluar(payload: dict) -> dict:
    fc_bpm = payload.get("fc_bpm")
    categoria = payload.get("categoria")
    perfil = payload.get("perfil") or {}
    edad = payload.get("edad", perfil.get("edad"))
    nivel_estres_auto = payload.get("nivel_estres_auto")
    hrv_actual = payload.get("hrv_rmssd_ms")
    horas_sueno = payload.get("horas_sueno")
    historial = payload.get("historial") or []

    resultado: dict[str, Any] = {
        "comparacion_poblacional": None,
        "nivel_estres_hrv": None,
        "nivel_estres_combinado": None,
        "comparacion_personal": None,
        "recomendaciones": [],
    }

    hrv_previo_reposo = [h.get("hrv_rmssd_ms") for h in historial if h.get("context") == "reposo"]
    nivel_estres_hrv = calcular_estres_hrv(hrv_actual, hrv_previo_reposo)
    nivel_estres_combinado = combinar_estres(nivel_estres_auto, nivel_estres_hrv)
    resultado["nivel_estres_hrv"] = nivel_estres_hrv
    resultado["nivel_estres_combinado"] = nivel_estres_combinado

    if fc_bpm is not None and categoria:
        try:
            referencia = cargar_referencia()
            comp = clasificar_vs_poblacion(float(fc_bpm), categoria, edad, referencia)
            resultado["comparacion_poblacional"] = comp
            etiqueta = ETIQUETAS_CATEGORIA.get(categoria, categoria)
            if comp == "alta":
                resultado["recomendaciones"].append(
                    f"Tu FC ({fc_bpm:.0f} bpm) en '{etiqueta}' está por encima de lo típico "
                    f"para tu edad. Si ocurre de forma puntual puede deberse a cafeína, calor "
                    f"o esfuerzo reciente; si se repite seguido, vale la pena comentarlo con "
                    f"un profesional de salud."
                )
            elif comp == "baja":
                resultado["recomendaciones"].append(
                    f"Tu FC ({fc_bpm:.0f} bpm) en '{etiqueta}' está por debajo de lo típico "
                    f"para tu edad, lo cual suele ser buena señal si entrenas regularmente. "
                    f"Si sientes mareo o fatiga inusual, consúltalo."
                )

            if comp in ("alta", "baja"):
                dias_actividad = perfil.get("dias_actividad_semana")
                if categoria == "reposo" and comp == "alta" and dias_actividad is not None and dias_actividad >= 3:
                    resultado["recomendaciones"].append(
                        "Como reportas actividad física regular, una FC en reposo por encima de "
                        "lo típico es menos frecuente en personas activas; si se repite, coméntalo "
                        "con un profesional."
                    )
                medicamentos = perfil.get("medicamentos")
                if medicamentos:
                    resultado["recomendaciones"].append(
                        f"Recuerda que tomas {medicamentos}; algunos medicamentos afectan la FC, "
                        f"así que comparte este resultado con quien te los recetó."
                    )
        except FileNotFoundError:
            resultado["comparacion_poblacional"] = "referencia_no_entrenada"

    if horas_sueno is not None:
        if horas_sueno < 6:
            resultado["recomendaciones"].append(
                f"Dormiste {horas_sueno:.1f} h, por debajo de las 7-9 h recomendadas para "
                f"adultos. El sueño corto se asocia con FC de reposo más alta al día "
                f"siguiente; priorizar descanso ayuda a que tu corazón trabaje menos en "
                f"reposo."
            )
        elif horas_sueno > 9:
            resultado["recomendaciones"].append(
                f"Dormiste {horas_sueno:.1f} h, más de lo habitual. Si es algo puntual no "
                f"hay problema; si es un patrón constante junto con cansancio, coméntalo "
                f"con un profesional."
            )

    if nivel_estres_combinado is not None and nivel_estres_combinado >= 3.5:
        origen = []
        if nivel_estres_auto is not None:
            origen.append("lo que reportaste")
        if nivel_estres_hrv is not None:
            origen.append("tu variabilidad de FC")
        fuente = " y ".join(origen) if origen else "las señales disponibles"
        resultado["recomendaciones"].append(
            f"Nivel de estrés combinado alto ({nivel_estres_combinado}/5), según {fuente}. "
            f"Técnicas de respiración lenta, pausas activas o actividad física moderada "
            f"suelen ayudar a bajar la FC en momentos de estrés."
        )
        condiciones = perfil.get("condiciones_salud")
        if condiciones:
            resultado["recomendaciones"].append(
                f"Ya que reportas la condición de salud \"{condiciones}\", vale la pena que "
                f"compartas estos niveles de estrés con tu médico si se mantienen en el tiempo."
            )
    elif nivel_estres_hrv is None and hrv_actual is not None:
        resultado["recomendaciones"].append(
            f"Aún no hay suficiente historial de HRV en reposo para comparar esta medición "
            f"contra tu propio baseline (se necesitan al menos {MIN_PUNTOS_HRV_BASELINE} "
            f"mediciones de HRV en reposo)."
        )

    historial_con_actual = historial + [{
        "bpm": fc_bpm,
        "context": categoria,
        "stress_combined": nivel_estres_combinado,
        "sleep_hours": horas_sueno,
    }]
    resultado["comparacion_personal"] = calcular_patrones(historial_con_actual, perfil)

    if not resultado["recomendaciones"]:
        resultado["recomendaciones"].append(
            "Todo dentro de rangos esperados con la información disponible."
        )

    return resultado


# ==============================================================================
# 5. PUNTO DE ENTRADA (mismo contrato que heart_rate.py)
# ==============================================================================

def success(data: dict) -> None:
    print(json.dumps({"ok": True, "data": data}, ensure_ascii=False, default=str))


def failure(detail: str, status_code: int = 500) -> None:
    print(json.dumps({"ok": False, "detail": detail, "status_code": status_code}, ensure_ascii=False))


def _forzar_utf8_en_streams() -> None:
    """En Windows, cuando Node lanza este script como subproceso, stdin/stdout
    a veces heredan el codepage de la consola (p. ej. cp1252) en vez de UTF-8.
    Como el JSON que entra/sale tiene acentos y eñes (comentarios, recomen-
    daciones), eso produce caracteres irreconocibles en el navegador.
    Forzamos UTF-8 explicitamente en ambos extremos para que sea consistente
    sin importar el sistema operativo."""
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8")
            except Exception:
                pass


def main() -> None:
    _forzar_utf8_en_streams()
    action = sys.argv[1] if len(sys.argv) > 1 else "evaluar"
    payload = json.loads(sys.stdin.read() or "{}")

    try:
        if action == "patrones":
            historial = payload.get("historial") or []
            perfil = payload.get("perfil") or {}
            success({"comparacion_personal": calcular_patrones(historial, perfil)})
            return

        success(evaluar(payload))
    except Exception as error:  # nunca debe tumbar el guardado de la medicion en Node
        failure(str(error))


if __name__ == "__main__":
    main()
