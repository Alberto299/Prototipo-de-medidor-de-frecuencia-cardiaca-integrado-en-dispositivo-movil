import csv
import math
from pathlib import Path

CSV_PATH = Path(__file__).with_name("tabla_resultados.csv")


def to_float(value):
    value = (value or "").strip()
    if not value:
        return None
    return float(value)


def mean(values):
    return sum(values) / len(values)


def std(values):
    if len(values) < 2:
        return 0.0
    avg = mean(values)
    return math.sqrt(sum((value - avg) ** 2 for value in values) / (len(values) - 1))


def main():
    rows = []
    with CSV_PATH.open(newline="", encoding="utf-8") as file:
        reader = csv.DictReader(file)
        for row in reader:
            ox = to_float(row.get("fc_oximetro_bpm"))
            app = to_float(row.get("fc_app_bpm"))
            if ox is None or app is None:
                continue

            abs_error = abs(app - ox)
            pct_error = (abs_error / ox) * 100
            row["error_absoluto_bpm"] = f"{abs_error:.2f}"
            row["error_porcentual"] = f"{pct_error:.2f}"
            rows.append((ox, app, abs_error, pct_error))

    if not rows:
        print("No hay mediciones validas. Llena fc_oximetro_bpm y fc_app_bpm.")
        return

    ox_values = [row[0] for row in rows]
    app_values = [row[1] for row in rows]
    abs_errors = [row[2] for row in rows]
    pct_errors = [row[3] for row in rows]

    print(f"Mediciones validas: {len(rows)}")
    print(f"FC oximetro promedio: {mean(ox_values):.2f} BPM")
    print(f"FC app promedio: {mean(app_values):.2f} BPM")
    print(f"Error absoluto medio: {mean(abs_errors):.2f} BPM")
    print(f"Desviacion estandar error absoluto: {std(abs_errors):.2f} BPM")
    print(f"Error porcentual medio: {mean(pct_errors):.2f}%")
    print(f"Desviacion estandar error porcentual: {std(pct_errors):.2f}%")
    print(f"Error porcentual minimo: {min(pct_errors):.2f}%")
    print(f"Error porcentual maximo: {max(pct_errors):.2f}%")


if __name__ == "__main__":
    main()
