import json
import sys
from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.signal import butter, filtfilt, find_peaks

FPS_DEFAULT = 30
REQUIRED_PEAKS = 11
MIN_RR_SECONDS = 0.25
MAX_RR_SECONDS = 2
MAX_RR_VARIATION = 0.2


@dataclass
class ApiError(Exception):
    detail: str
    status_code: int = 422
    meta: dict[str, Any] | None = None


MIN_RR_INTERVALS_PARA_HRV = 8


def calcular_rmssd_ms(rr_intervals_seconds: np.ndarray | None) -> float | None:
    """RMSSD (variabilidad de FC) a partir de los intervalos R-R "limpios" de
    toda la senal capturada (ver limpiar_rr_intervals). Con pocos intervalos
    la estimacion es ruidosa, asi que exigimos un minimo antes de devolver un
    numero; por debajo de eso, es mejor decir "sin dato" que dar un valor
    poco confiable. Aun con el minimo esto sigue siendo una estimacion de
    HRV "ultra-corta" (segundos, no los 5 minutos de una medicion clinica),
    pero sirve como senal relativa contra el propio historial del usuario
    (ver python/analisis_medicion.py)."""
    if rr_intervals_seconds is None or len(rr_intervals_seconds) < MIN_RR_INTERVALS_PARA_HRV:
        return None
    rr_ms = np.asarray(rr_intervals_seconds, dtype=np.float64) * 1000.0
    diffs = np.diff(rr_ms)
    if len(diffs) == 0:
        return None
    return round(float(np.sqrt(np.mean(diffs ** 2))), 1)


def limpiar_rr_intervals(peaks: np.ndarray, fps: int) -> np.ndarray:
    """Arma los intervalos R-R usando TODOS los picos detectados en la señal
    capturada -no solo la ventana de 10 que se usa para confirmar el BPM
    estable- y descarta los que no son plausibles: fuera del rango humano, o
    que saltan demasiado respecto al intervalo anterior (probable pico
    perdido o falso positivo por movimiento/parpadeo de luz). Mas
    intervalos limpios = RMSSD mas confiable, sin pedirle al usuario que
    espere mas tiempo del que ya capturo para el BPM."""
    if peaks is None or len(peaks) < 2:
        return np.array([])

    crudos = np.diff(peaks) / fps
    limpios = []
    anterior = None
    for rr in crudos:
        if not (MIN_RR_SECONDS <= rr <= MAX_RR_SECONDS):
            anterior = None  # corta la cadena: no comparar el siguiente contra un hueco
            continue
        if anterior is not None and abs(rr - anterior) / anterior > 0.25:
            anterior = rr
            continue
        limpios.append(rr)
        anterior = rr

    return np.array(limpios)


def normalizar_y_filtrar(signal: np.ndarray, fps: int) -> tuple[np.ndarray, float]:
    """Normalizacion (percentiles 5/95) + filtro pasabanda Butterworth
    compartidos por calcular_bpm y debug_signal. Antes cada uno tenia su
    propio pipeline (debug_signal aplicaba ademas una potencia cubica y un
    z-score que calcular_bpm no usa), asi que las metricas de /api/debug-senal
    (bpm/snr por ventana) podian no coincidir con el bpm oficial de la misma
    captura. Al compartir esta funcion, ambos ven exactamente la misma señal
    que usa el detector de picos real."""
    p5, p95 = np.percentile(signal, [5, 95])
    signal_range = p95 - p5
    normalized = np.clip((signal - p5) / (signal_range + 1e-10), 0, 1)

    try:
        b, a = butter(4, [0.67, 3.0], btype="band", fs=fps)
        processed = filtfilt(b, a, normalized)
    except Exception:
        processed = normalized

    return processed, float(signal_range)


def calcular_bpm(valores_rojos: list[float], fps: int = FPS_DEFAULT) -> tuple[float, list[float], int, np.ndarray | None]:
    signal = np.array(valores_rojos, dtype=np.float64)

    if len(signal) < fps * 4:
        raise ApiError("SENAL_INSUFICIENTE", 400, {"picos_detectados": 0})

    processed, signal_range = normalizar_y_filtrar(signal, fps)
    if signal_range < 1e-6:
        raise ApiError("SIN_DEDO", 422, {"picos_detectados": 0})

    min_distance = int(fps * 0.33)
    peaks, _ = find_peaks(
        processed,
        distance=min_distance,
        prominence=np.std(processed) * 0.5,
    )

    if len(peaks) < REQUIRED_PEAKS:
        raise ApiError("BUSCANDO_PULSO", 422, {"picos_detectados": int(len(peaks))})

    rr_intervals = None
    stable_peaks = 0

    for start in range(len(peaks) - REQUIRED_PEAKS, -1, -1):
        peak_window = peaks[start : start + REQUIRED_PEAKS]
        candidate_rr = np.diff(peak_window) / fps
        median_rr = np.median(candidate_rr)
        deviation = np.std(candidate_rr)
        is_human = MIN_RR_SECONDS <= median_rr <= MAX_RR_SECONDS
        is_stable = deviation < MAX_RR_VARIATION

        if is_human and is_stable:
            rr_intervals = candidate_rr
            stable_peaks = REQUIRED_PEAKS
            break

    if rr_intervals is None:
        raise ApiError(
            "ESTABILIZANDO_SENAL",
            422,
            {"picos_detectados": min(int(len(peaks)), REQUIRED_PEAKS - 1)},
        )

    bpm = 60.0 / np.mean(rr_intervals)
    debug_sample = processed[-fps * 5 :].tolist()
    # Para el BPM se usa la ventana corta y estable de arriba (evita que un
    # tramo ruidoso al inicio de la captura contamine el numero mostrado).
    # Para el HRV usamos TODOS los picos validos de la captura completa: mas
    # intervalos R-R = RMSSD mas confiable, y no le cuesta tiempo extra al
    # usuario porque la señal ya fue capturada.
    rr_intervals_hrv = limpiar_rr_intervals(peaks, fps)
    return round(float(bpm), 1), debug_sample, stable_peaks, rr_intervals_hrv


def debug_signal(valores_rojos: list[float], fps: int = FPS_DEFAULT) -> dict[str, Any]:
    signal = np.array(valores_rojos, dtype=np.float64)

    if len(signal) < fps * 4:
        raise ApiError("SENAL_INSUFICIENTE", 400, {"picos_detectados": 0})

    # Misma normalizacion + filtro que calcular_bpm (ver normalizar_y_filtrar):
    # asi el bpm/snr por ventana que devuelve este endpoint de depuracion
    # coincide con lo que realmente ve el detector de picos, en vez de venir
    # de un pipeline distinto.
    filtered, signal_range = normalizar_y_filtrar(signal, fps)

    bpm, debug_sample, peaks_count, _rr = calcular_bpm(valores_rojos, fps)
    window_size = fps * 10
    window_count = len(filtered) // window_size
    windows = []

    for i in range(window_count):
        window = filtered[i * window_size : (i + 1) * window_size]
        amplitude = float(np.max(window) - np.min(window))

        fft_vals = np.abs(np.fft.rfft(window))
        freqs = np.fft.rfftfreq(len(window), d=1.0 / fps)
        idx = np.where((freqs >= 0.67) & (freqs <= 3.0))[0]

        window_bpm = None
        snr = 0.0
        if len(idx) > 0:
            peak_idx = np.argmax(fft_vals[idx])
            window_bpm = float(freqs[idx[peak_idx]] * 60)
            snr = float(fft_vals[idx[peak_idx]] ** 2 / (np.sum(fft_vals[idx] ** 2) + 1e-10))

        windows.append(
            {
                "ventana": i + 1,
                "bpm": round(window_bpm, 1) if window_bpm else None,
                "amplitud": round(amplitude, 4),
                "snr": round(snr, 4),
            }
        )

    return {
        "bpm": bpm,
        "picos_detectados": peaks_count,
        "total_frames": len(signal),
        "rango_crudo": round(float(signal_range), 2),
        "senal_debug": debug_sample,
        "senal_cruda_muestra": signal[: fps * 10 : 3].tolist(),
        "senal_filtrada_muestra": filtered[: fps * 10 : 3].tolist(),
        "ventanas": windows,
    }


def success(data: dict[str, Any]) -> None:
    print(json.dumps({"ok": True, "data": data}, ensure_ascii=False))


def failure(error: ApiError) -> None:
    print(
        json.dumps(
            {
                "ok": False,
                "detail": error.detail,
                "status_code": error.status_code,
                "meta": error.meta or {},
            },
            ensure_ascii=False,
        )
    )


def _forzar_utf8_en_streams() -> None:
    """En Windows, cuando Node lanza este script como subproceso, stdin/stdout
    a veces heredan el codepage de la consola (p. ej. cp1252) en vez de UTF-8.
    Como el JSON que entra/sale tiene acentos y eñes, eso produce caracteres
    irreconocibles en el navegador. Forzamos UTF-8 explicitamente en ambos
    extremos para que sea consistente sin importar el sistema operativo."""
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8")
            except Exception:
                pass


def main() -> None:
    _forzar_utf8_en_streams()
    action = sys.argv[1] if len(sys.argv) > 1 else "measure"
    payload = json.loads(sys.stdin.read() or "{}")
    valores_rojos = payload.get("valores_rojos") or payload.get("valoresRojos") or []
    fps = int(payload.get("fps") or FPS_DEFAULT)

    try:
      if action == "debug":
          success(debug_signal(valores_rojos, fps))
          return

      bpm, debug_sample, peaks_count, rr_intervals = calcular_bpm(valores_rojos, fps)
      success(
          {
              "bpm": bpm,
              "mensaje": "Medicion procesada correctamente.",
              "senal_debug": debug_sample,
              "picos_detectados": peaks_count,
              "hrv_rmssd_ms": calcular_rmssd_ms(rr_intervals),
          }
      )
    except ApiError as error:
        failure(error)


if __name__ == "__main__":
    main()
