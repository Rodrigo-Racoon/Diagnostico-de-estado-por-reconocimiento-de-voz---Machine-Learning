import io
import numpy as np
import librosa
import soundfile as sf
from flask import Flask, request, jsonify
from flask_cors import CORS
 
app = Flask(__name__)
CORS(app)
 
# =============================================================
# SECCIÓN 1: EXTRACCIÓN DE CARACTERÍSTICAS (librosa)
# =============================================================
 
def extract_features(audio_bytes: bytes) -> dict:
    """
    Carga el audio recibido desde el frontend y extrae las
    características acústicas usando librosa.
    """
    audio_file = io.BytesIO(audio_bytes)
    y, sr = librosa.load(audio_file, sr=None, mono=True)
 
    # ── Pitch (frecuencia fundamental) ────────────────────────
    pitches, magnitudes = librosa.piptrack(y=y, sr=sr)
    pitch_values = []
    for t in range(pitches.shape[1]):
        idx = magnitudes[:, t].argmax()
        pitch = pitches[idx, t]
        if pitch > 50:
            pitch_values.append(pitch)
 
    pitch_mean     = float(np.mean(pitch_values))     if pitch_values else 0.0
    tone_variation = float(np.std(pitch_values))      if pitch_values else 0.0
 
    # ── Energía RMS ───────────────────────────────────────────
    rms         = librosa.feature.rms(y=y)[0]
    energy_mean = float(np.mean(rms))
 
    # ── Pausas ────────────────────────────────────────────────
    intervals = librosa.effects.split(y, top_db=20)
    pause_count = max(0, len(intervals) - 1)
    pause_durations = []
    for i in range(1, len(intervals)):
        gap = (intervals[i][0] - intervals[i-1][1]) / sr
        if gap > 0.1:
            pause_durations.append(gap)
    pause_duration_mean = float(np.mean(pause_durations)) if pause_durations else 0.0
 
    # ── Velocidad del habla ───────────────────────────────────
    duration    = librosa.get_duration(y=y, sr=sr)
    onsets      = librosa.onset.onset_detect(y=y, sr=sr, units='time')
    speech_rate = len(onsets) / duration if duration > 0 else 0.0
 
    # ── MFCC ─────────────────────────────────────────────────
    mfcc      = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
    mfcc_mean = mfcc.mean(axis=1).tolist()
 
    # ── Jitter ───────────────────────────────────────────────
    jitter = (float(np.std(pitch_values)) / pitch_mean * 100) if pitch_mean > 0 else 0.0
    jitter = min(jitter, 10.0)
 
    # ── Shimmer ──────────────────────────────────────────────
    shimmer = (float(np.std(rms)) / energy_mean * 100) if energy_mean > 0 else 0.0
    shimmer = min(shimmer, 10.0)
 
    # ── Espectro / brillo ─────────────────────────────────────
    # Centroid espectral: valores altos → voz más "brillante" (ansiedad/enojo)
    spec_centroid = float(np.mean(librosa.feature.spectral_centroid(y=y, sr=sr)))
 
    # ── ZCR (Zero Crossing Rate) ──────────────────────────────
    # Alta ZCR puede indicar voz tensa o temblorosa
    zcr = float(np.mean(librosa.feature.zero_crossing_rate(y=y)))
 
    return {
        "pitch":          round(pitch_mean, 2),
        "speed":          round(speech_rate, 2),
        "pauses":         pause_count,
        "pauseDuration":  round(pause_duration_mean, 3),
        "energy":         round(energy_mean, 4),
        "toneVariation":  round(tone_variation, 2),
        "jitter":         round(jitter, 2),
        "shimmer":        round(shimmer, 2),
        "specCentroid":   round(spec_centroid, 2),
        "zcr":            round(zcr, 5),
        "mfcc":           [round(v, 4) for v in mfcc_mean],
        "duration":       round(duration, 2)
    }
 
 
# =============================================================
# SECCIÓN 2: SISTEMA EXPERTO — 6 ESTADOS
# =============================================================
 
def run_expert_system(features: dict) -> dict:
    f = features
    scores = {
        "fatiga":   0,
        "estres":   0,
        "ansiedad": 0,
        "tristeza": 0,
        "calma":    0,
        "enojo":    0,
    }
    active_rules = {k: [] for k in scores}

    # ── FATIGA ────────────────────────────────────────────────
    # Voz baja, lenta, apagada, muchas pausas largas
    if f["pitch"] < 100:
        scores["fatiga"] += 30
        active_rules["fatiga"].append("R1: pitch muy bajo")
    if f["pauseDuration"] > 1.2:
        scores["fatiga"] += 25
        active_rules["fatiga"].append("R1: pausas muy largas")
    if f["energy"] < 0.02:
        scores["fatiga"] += 30
        active_rules["fatiga"].append("R2: energía muy baja")
    if f["speed"] < 2.5:
        scores["fatiga"] += 25
        active_rules["fatiga"].append("R2: velocidad muy lenta")
    if f["toneVariation"] < 25:
        scores["fatiga"] += 20
        active_rules["fatiga"].append("R3: voz completamente monótona")

    # ── ESTRÉS ────────────────────────────────────────────────
    # Habla rápida, jitter alto, pocas pausas, energía media-alta
    if f["speed"] > 5.5:
        scores["estres"] += 30
        active_rules["estres"].append("R4: habla muy acelerada")
    if f["jitter"] > 3.5:
        scores["estres"] += 25
        active_rules["estres"].append("R5: jitter alto")
    if f["shimmer"] > 4.0:
        scores["estres"] += 20
        active_rules["estres"].append("R5: shimmer alto")
    if f["pauses"] < 2 and f["speed"] > 4.5:
        scores["estres"] += 25
        active_rules["estres"].append("R6: pocas pausas + habla rápida")
    if f["toneVariation"] > 90 and f["speed"] > 4.5:
        scores["estres"] += 20
        active_rules["estres"].append("R6: variación tonal errática con velocidad alta")

    # ── ANSIEDAD ──────────────────────────────────────────────
    # Voz temblorosa, jitter medio-alto, ZCR alta, habla irregular
    if f["jitter"] > 2.5 and f["shimmer"] > 3.0:
        scores["ansiedad"] += 30
        active_rules["ansiedad"].append("R7: inestabilidad vocal combinada")
    if f["zcr"] > 0.10:
        scores["ansiedad"] += 25
        active_rules["ansiedad"].append("R8: ZCR alta")
    if f["speed"] > 4.0 and f["pauses"] < 2:
        scores["ansiedad"] += 20
        active_rules["ansiedad"].append("R7: habla sin pausas")
    if f["toneVariation"] > 85 and f["energy"] < 0.05:
        scores["ansiedad"] += 25
        active_rules["ansiedad"].append("R8: variación tonal alta con poca energía")

    # ── TRISTEZA ──────────────────────────────────────────────
    # Voz muy lenta, baja, apagada, muchas pausas
    if f["pitch"] < 115 and f["energy"] < 0.03:
        scores["tristeza"] += 35
        active_rules["tristeza"].append("R9: pitch y energía bajos combinados")
    if f["speed"] < 2.8:
        scores["tristeza"] += 30
        active_rules["tristeza"].append("R9: habla muy lenta")
    if f["pauses"] > 6:
        scores["tristeza"] += 20
        active_rules["tristeza"].append("R10: exceso de pausas")
    if f["toneVariation"] < 30:
        scores["tristeza"] += 20
        active_rules["tristeza"].append("R10: voz apagada y plana")

    # ── CALMA ─────────────────────────────────────────────────
    # Pitch y velocidad moderados, voz estable, energía equilibrada
    if 110 <= f["pitch"] <= 180:
        scores["calma"] += 20
        active_rules["calma"].append("R11: pitch en rango calmado")
    if 2.5 <= f["speed"] <= 5.0:
        scores["calma"] += 20
        active_rules["calma"].append("R11: velocidad normal")
    if f["jitter"] < 2.0 and f["shimmer"] < 3.0:
        scores["calma"] += 30
        active_rules["calma"].append("R12: voz estable")
    if 0.02 <= f["energy"] <= 0.08:
        scores["calma"] += 15
        active_rules["calma"].append("R12: energía equilibrada")
    if f["toneVariation"] >= 30 and f["toneVariation"] <= 80:
        scores["calma"] += 15
        active_rules["calma"].append("R12: variación tonal natural")

    # ── ENOJO ─────────────────────────────────────────────────
    # Pitch MUY alto + energía MUY alta + shimmer alto + habla cortada
    if f["pitch"] > 220 and f["energy"] > 0.08:
        scores["enojo"] += 40
        active_rules["enojo"].append("R13: pitch y energía extremos")
    if f["shimmer"] > 5.0:
        scores["enojo"] += 25
        active_rules["enojo"].append("R14: shimmer muy alto")
    if f["specCentroid"] > 3500 and f["energy"] > 0.07:
        scores["enojo"] += 25
        active_rules["enojo"].append("R14: centroide espectral alto + energía alta")
    if f["speed"] > 5.0 and f["pauses"] < 2 and f["energy"] > 0.07:
        scores["enojo"] += 20
        active_rules["enojo"].append("R13: habla agresiva sin pausas")

    # ── Normalizar ────────────────────────────────────────────
    for k in scores:
        scores[k] = min(scores[k], 100)

    # ── Diagnóstico principal ─────────────────────────────────
    best_state = max(scores, key=lambda k: scores[k])
    best_score = scores[best_state]

    state_labels = {
        "fatiga":   "Fatiga Detectada",
        "estres":   "Estrés Detectado",
        "ansiedad": "Ansiedad Detectada",
        "tristeza": "Tristeza Detectada",
        "calma":    "Calma / Relajado",
        "enojo":    "Enojo Detectado",
    }

    # Si calma y el mejor estado están muy cerca, gana calma
    if best_state != "calma" and best_score - scores["calma"] < 15:
        best_state = "calma"
        best_score = scores["calma"]

    if best_score > 35:
        main_diagnosis = state_labels[best_state]
        confidence     = best_score
    else:
        main_diagnosis = "Estado Normal / Calma"
        confidence     = scores["calma"]

    return {
        "main":        main_diagnosis,
        "confidence":  confidence,
        "scores":      scores,
        "activeRules": active_rules,
    }
 
# =============================================================
# SECCIÓN 3: ENDPOINTS FLASK
# =============================================================
 
@app.route("/", methods=["GET"])
def index():
    return jsonify({
        "status":  "ok",
        "message": "VoxDiag backend activo. Envía audio a POST /analyze"
    })
 
 
@app.route("/analyze", methods=["POST"])
def analyze():
    """
    Recibe audio (multipart/form-data), extrae características
    y aplica el sistema experto de 6 estados.
 
    Retorna JSON:
        {
          "features":  { pitch, speed, pauses, ... },
          "diagnosis": { main, confidence, scores: {fatiga,estres,ansiedad,...}, activeRules }
        }
    """
    if "audio" not in request.files:
        return jsonify({"error": "No se recibió archivo de audio"}), 400
 
    audio_file  = request.files["audio"]
    audio_bytes = audio_file.read()
 
    if len(audio_bytes) == 0:
        return jsonify({"error": "El archivo de audio está vacío"}), 400
 
    try:
        features  = extract_features(audio_bytes)
        diagnosis = run_expert_system(features)
        return jsonify({
            "features":  features,
            "diagnosis": diagnosis
        })
    except Exception as e:
        return jsonify({"error": f"Error procesando audio: {str(e)}"}), 500
 
 
@app.route("/rules", methods=["GET"])
def get_rules():
    """Devuelve todas las reglas del sistema experto en JSON."""
    rules = {
        "fatiga":   [
            {"id": "R1", "condition": "pitch < 120 Hz AND pausaDuracion > 0.8s",   "conclusion": "fatiga posible",    "weight": 55},
            {"id": "R2", "condition": "energia < 0.03 AND velocidad < 3.5 syl/s",  "conclusion": "fatiga confirmada", "weight": 45},
            {"id": "R3", "condition": "variacionTonal < 40 Hz",                    "conclusion": "monotonía vocal",   "weight": 20},
        ],
        "estres":   [
            {"id": "R4", "condition": "pitch > 160 Hz AND velocidad > 4.5 syl/s",  "conclusion": "estrés posible",    "weight": 55},
            {"id": "R5", "condition": "jitter > 2.5% AND shimmer > 3%",            "conclusion": "tensión vocal",     "weight": 40},
            {"id": "R6", "condition": "pausas < 2 AND energia > 0.05",             "conclusion": "activación alta",   "weight": 25},
        ],
        "ansiedad": [
            {"id": "R7", "condition": "jitter > 2.0 AND velocidad > 4.0 AND pausas < 3", "conclusion": "ansiedad posible", "weight": 55},
            {"id": "R8", "condition": "ZCR > 0.08 OR variacionTonal > 70 Hz",            "conclusion": "tensión nerviosa",  "weight": 45},
        ],
        "tristeza": [
            {"id": "R9",  "condition": "pitch < 130 Hz AND energia < 0.04 AND velocidad < 3.0", "conclusion": "tristeza posible",   "weight": 60},
            {"id": "R10", "condition": "pausas > 5 AND variacionTonal < 35 Hz",                 "conclusion": "voz apagada",        "weight": 40},
        ],
        "calma":    [
            {"id": "R11", "condition": "120 <= pitch <= 160 AND 3.0 <= velocidad <= 4.5",       "conclusion": "parámetros normales", "weight": 50},
            {"id": "R12", "condition": "jitter < 1.5 AND shimmer < 2.0 AND energia estable",    "conclusion": "voz estable",        "weight": 50},
        ],
        "enojo":    [
            {"id": "R13", "condition": "pitch > 180 Hz AND energia > 0.07",                     "conclusion": "enojo posible",      "weight": 65},
            {"id": "R14", "condition": "shimmer > 4 AND specCentroid > 3000",                   "conclusion": "agresividad vocal",  "weight": 45},
        ],
    }
    return jsonify(rules)
 
 
if __name__ == "__main__":
    print("=" * 55)
    print("  VoxDiag — Backend Flask  (6 estados)")
    print("  Servidor: http://localhost:5000")
    print("  Endpoint: POST http://localhost:5000/analyze")
    print("=" * 55)
    app.run(debug=True, host="0.0.0.0", port=5000)
