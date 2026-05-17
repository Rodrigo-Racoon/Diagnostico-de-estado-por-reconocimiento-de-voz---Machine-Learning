// ================================================================
//  VoxDiag — app.js
//  Versión 2.0: 6 estados · calidad de audio · historial ·
//               recomendaciones · cámara + face-api.js
// ================================================================
 
// ── Estado global ────────────────────────────────────────────
let mediaRecorder   = null;
let audioChunks     = [];
let isRecording     = false;
let timerInterval   = null;
let seconds         = 0;
let audioContext    = null;
let analyser        = null;
let animFrameId     = null;
let hasRecording    = false;
 
// Cámara / face-api
let cameraStream    = null;
let faceInterval    = null;
let lastFaceResult  = null;
let cameraActive    = false;
let faceApiReady    = false;
 
// Historial (en memoria; opcionalmente localStorage)
let sessionHistory  = [];
 
// Calidad de audio
let qualityInterval = null;
let volumeSamples   = [];
 
// ── Canvas de onda ────────────────────────────────────────────
const canvas = document.getElementById('waveformCanvas');
const ctx    = canvas.getContext('2d');
 
// ================================================================
// SECCIÓN 1 — VISUALIZACIÓN DE ONDA
// ================================================================
 
function drawIdle() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(0,229,200,0.05)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (canvas.height / 4) * i);
    ctx.lineTo(canvas.width, (canvas.height / 4) * i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(0,229,200,0.15)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height / 2);
  ctx.lineTo(canvas.width, canvas.height / 2);
  ctx.stroke();
}
 
function drawLiveWave() {
  if (!analyser) return;
  animFrameId = requestAnimationFrame(drawLiveWave);
 
  const bufferLen = analyser.frequencyBinCount;
  const dataArr   = new Uint8Array(bufferLen);
  analyser.getByteTimeDomainData(dataArr);
 
  // Muestra de volumen para indicador de calidad
  const sum = dataArr.reduce((a, v) => a + Math.abs(v - 128), 0);
  volumeSamples.push(sum / bufferLen);
  if (volumeSamples.length > 30) volumeSamples.shift();
  updateQualityIndicator();
 
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(0,229,200,0.04)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (canvas.height / 4) * i);
    ctx.lineTo(canvas.width, (canvas.height / 4) * i);
    ctx.stroke();
  }
 
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0,   'rgba(0,229,200,0.0)');
  gradient.addColorStop(0.3, 'rgba(0,229,200,0.9)');
  gradient.addColorStop(0.7, 'rgba(0,168,255,0.9)');
  gradient.addColorStop(1,   'rgba(0,229,200,0.0)');
 
  ctx.strokeStyle = gradient;
  ctx.lineWidth   = 2.5;
  ctx.shadowBlur  = 12;
  ctx.shadowColor = '#00e5c8';
  ctx.beginPath();
  const sliceW = canvas.width / bufferLen;
  let x = 0;
  for (let i = 0; i < bufferLen; i++) {
    const v = dataArr[i] / 128.0;
    const y = (v * canvas.height) / 2;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    x += sliceW;
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
}
 
function drawPlaybackWave(data) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(0,229,200,0.08)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (canvas.height / 4) * i);
    ctx.lineTo(canvas.width, (canvas.height / 4) * i);
    ctx.stroke();
  }
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0,   'rgba(57,255,140,0)');
  grad.addColorStop(0.5, 'rgba(57,255,140,0.8)');
  grad.addColorStop(1,   'rgba(57,255,140,0)');
  ctx.strokeStyle = grad;
  ctx.lineWidth   = 2;
  ctx.beginPath();
  const step = canvas.width / data.length;
  for (let i = 0; i < data.length; i++) {
    const y = (data[i] / 255.0) * canvas.height;
    i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * step, y);
  }
  ctx.stroke();
}
 
 
// ================================================================
// SECCIÓN 2 — INDICADOR DE CALIDAD DE AUDIO
// ================================================================
 
function updateQualityIndicator() {
  if (!volumeSamples.length) return;
  const avg = volumeSamples.reduce((a, b) => a + b, 0) / volumeSamples.length;
  const badge = document.getElementById('qualityBadge');
  const bar   = document.getElementById('qualityBar');
  const pct   = Math.min((avg / 20) * 100, 100);
  bar.style.width = pct + '%';
 
  if (avg < 2) {
    badge.textContent      = '⚠ SILENCIO — habla más fuerte';
    badge.style.color      = 'var(--red)';
    bar.style.background   = 'var(--red)';
  } else if (avg < 6) {
    badge.textContent      = '⚡ SEÑAL BAJA — acércate al micrófono';
    badge.style.color      = 'var(--yellow)';
    bar.style.background   = 'var(--yellow)';
  } else if (avg > 18) {
    badge.textContent      = '🔴 SATURACIÓN — alejas el micrófono';
    badge.style.color      = 'var(--red)';
    bar.style.background   = 'var(--red)';
  } else {
    badge.textContent      = '✔ SEÑAL ÓPTIMA';
    badge.style.color      = 'var(--green)';
    bar.style.background   = 'var(--green)';
  }
}
 
function resetQuality() {
  volumeSamples = [];
  const badge = document.getElementById('qualityBadge');
  const bar   = document.getElementById('qualityBar');
  badge.textContent    = 'EN ESPERA';
  badge.style.color    = 'var(--text-dim)';
  bar.style.width      = '0%';
  bar.style.background = 'var(--accent)';
}
 
 
// ================================================================
// SECCIÓN 3 — CÁMARA + FACE-API
// ================================================================
 
async function initFaceApi() {
  if (faceApiReady) return;
  try {
    await faceapi.tf.setBackend('cpu');
    await faceapi.tf.ready();

    await faceapi.nets.tinyFaceDetector.loadFromUri('./weights');
    await faceapi.nets.faceExpressionNet.loadFromUri('./weights');

    faceApiReady = true;
    console.log('face-api listo');
    document.getElementById('faceResultLabel').textContent = 'Listo — apunta tu rostro';

  } catch (e) {
    console.error('Error face-api:', e);
    document.getElementById('faceResultLabel').textContent = '⚠ Error cargando detección';
  }
}
 
async function toggleCamera() {
  if (cameraActive) {
    stopCamera();
  } else {
    await startCamera();
  }
}
 
async function startCamera() {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
    const video  = document.getElementById('faceVideo');
    video.srcObject = cameraStream;
    await video.play();
    cameraActive = true;

    // Mostrar contenedor y elementos
    document.getElementById('cameraPlaceholder').style.display = 'none';
    document.getElementById('cameraLive').style.display        = 'block';   // ← esto faltaba
    document.getElementById('faceVideo').style.display         = 'block';
    document.getElementById('faceCanvas').style.display        = 'block';
    document.getElementById('faceOverlay').style.display       = 'block';
    document.getElementById('btnCamera').textContent           = '⏹ Detener Cámara';
    document.getElementById('btnCamera').style.borderColor     = 'var(--red)';

    // Sincronizar tamaño del canvas con el video una vez que cargue
    video.addEventListener('loadedmetadata', () => {
      const fc = document.getElementById('faceCanvas');
      fc.width  = video.videoWidth  || 640;
      fc.height = video.videoHeight || 480;
    });

    await initFaceApi();
    if (faceApiReady) startFaceDetection();

  } catch (err) {
    alert('No se pudo acceder a la cámara. Permite el permiso en el navegador.');
  }
}
 
function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null;
  }
  clearInterval(faceInterval);
  faceInterval   = null;
  cameraActive   = false;
  lastFaceResult = null;

  document.getElementById('cameraPlaceholder').style.display = 'flex';
  document.getElementById('cameraLive').style.display        = 'none';    // ← agregar
  document.getElementById('faceVideo').style.display         = 'none';
  document.getElementById('faceCanvas').style.display        = 'none';
  document.getElementById('faceOverlay').style.display       = 'none';
  document.getElementById('btnCamera').textContent           = '📷 Activar Cámara';
  document.getElementById('btnCamera').style.borderColor     = 'var(--border)';
  document.getElementById('faceResultLabel').textContent     = '— sin datos —';
  document.getElementById('faceConfidence').textContent      = '';

  const fc  = document.getElementById('faceCanvas');
  const fct = fc.getContext('2d');
  fct.clearRect(0, 0, fc.width, fc.height);
}
 
function startFaceDetection() {
  const video      = document.getElementById('faceVideo');
  const faceCanvas = document.getElementById('faceCanvas');

  // Opciones optimizadas para CPU — inputSize más pequeño = más rápido
  const detectorOptions = new faceapi.TinyFaceDetectorOptions({
    inputSize: 160,
    scoreThreshold: 0.35
  });

  faceInterval = setInterval(async () => {
    if (!faceApiReady || !cameraActive) return;
    if (video.readyState < 2) return; // video aún no listo

    try {
      const result = await faceapi
        .detectSingleFace(video, detectorOptions)
        .withFaceExpressions();

      const fct = faceCanvas.getContext('2d');
      fct.clearRect(0, 0, faceCanvas.width, faceCanvas.height);

      if (result) {
        lastFaceResult = result.expressions;

        const scaleX = faceCanvas.width  / video.videoWidth;
        const scaleY = faceCanvas.height / video.videoHeight;
        const { x, y, width, height } = result.detection.box;
        const bx = x * scaleX;
        const by = y * scaleY;
        const bw = width  * scaleX;
        const bh = height * scaleY;

        // Caja principal
        fct.strokeStyle = 'rgba(0,229,200,0.85)';
        fct.lineWidth   = 2;
        fct.strokeRect(bx, by, bw, bh);

        // Esquinas decorativas
        const corner = 16;
        fct.strokeStyle = '#00e5c8';
        fct.lineWidth   = 3;
        fct.beginPath(); fct.moveTo(bx, by + corner); fct.lineTo(bx, by); fct.lineTo(bx + corner, by); fct.stroke();
        fct.beginPath(); fct.moveTo(bx + bw - corner, by); fct.lineTo(bx + bw, by); fct.lineTo(bx + bw, by + corner); fct.stroke();
        fct.beginPath(); fct.moveTo(bx, by + bh - corner); fct.lineTo(bx, by + bh); fct.lineTo(bx + corner, by + bh); fct.stroke();
        fct.beginPath(); fct.moveTo(bx + bw - corner, by + bh); fct.lineTo(bx + bw, by + bh); fct.lineTo(bx + bw, by + bh - corner); fct.stroke();

        // Puntos de referencia facial
        const landmarks = [
          [bx + bw * 0.30, by + bh * 0.38],
          [bx + bw * 0.70, by + bh * 0.38],
          [bx + bw * 0.50, by + bh * 0.55],
          [bx + bw * 0.35, by + bh * 0.73],
          [bx + bw * 0.65, by + bh * 0.73],
        ];
        landmarks.forEach(([lx, ly]) => {
          fct.beginPath();
          fct.arc(lx, ly, 3.5, 0, Math.PI * 2);
          fct.fillStyle = 'rgba(0,229,200,0.8)';
          fct.fill();
        });

        // Expresión dominante sobre el recuadro
        const sorted   = Object.entries(result.expressions).sort((a, b) => b[1] - a[1]);
        const top      = sorted[0];
        const emojiMap = { happy:'😊', sad:'😢', angry:'😠', fearful:'😨', disgusted:'🤢', surprised:'😲', neutral:'😐' };
        const label    = `${emojiMap[top[0]] || ''} ${top[0].toUpperCase()} ${(top[1]*100).toFixed(0)}%`;

        fct.fillStyle = 'rgba(0,229,200,0.95)';
        fct.font      = 'bold 13px monospace';
        fct.fillText(label, bx + 2, by > 20 ? by - 7 : by + bh + 18);

        // Badge inferior
        document.getElementById('faceResultLabel').textContent = `${emojiMap[top[0]] || ''} ${top[0].toUpperCase()}`;
        document.getElementById('faceConfidence').textContent  = `${(top[1]*100).toFixed(0)}%`;

        // Barras de expresiones
        const barsPanel = document.getElementById('faceExpBars');
        const barsList  = document.getElementById('faceBarsList');
        if (barsPanel) {
          barsPanel.style.display = 'block';
          const expColors = {
            happy:'#39ff8c', neutral:'#00e5c8', sad:'#00a8ff',
            fearful:'#ffd600', disgusted:'#ff6b35', angry:'#ff3d5a', surprised:'#c084fc'
          };
          barsList.innerHTML = sorted.map(([exp, val]) => `
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
              <div style="width:90px;font-size:0.58rem;color:var(--text-dim);letter-spacing:0.05em;text-transform:uppercase;">
                ${emojiMap[exp] || ''} ${exp}
              </div>
              <div style="flex:1;height:4px;background:var(--border);border-radius:2px;overflow:hidden;">
                <div style="width:${(val*100).toFixed(0)}%;height:100%;background:${expColors[exp]||'var(--accent)'};border-radius:2px;transition:width 0.4s ease;"></div>
              </div>
              <div style="width:34px;text-align:right;font-size:0.6rem;color:${expColors[exp]||'var(--accent)'};">
                ${(val*100).toFixed(0)}%
              </div>
            </div>
          `).join('');
        }

      } else {
        document.getElementById('faceResultLabel').textContent = '👤 Acerca tu rostro a la cámara';
        document.getElementById('faceConfidence').textContent  = '';
        if (document.getElementById('faceExpBars'))
          document.getElementById('faceExpBars').style.display = 'none';
      }
    } catch (e) {
      console.warn('Error en detección facial:', e);
    }

  }, 800); // cada 800ms para no sobrecargar CPU
}
 
 
// ================================================================
// SECCIÓN 4 — GRABACIÓN
// ================================================================
 
function toggleRecording() {
  isRecording ? stopRecording() : startRecording();
}
 
async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
 
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioContext.createMediaStreamSource(stream);
    analyser     = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
 
    mediaRecorder = new MediaRecorder(stream);
    audioChunks   = [];
    volumeSamples = [];
 
    mediaRecorder.addEventListener('dataavailable', e => {
      if (e.data.size > 0) audioChunks.push(e.data);
    });
 
    mediaRecorder.start(100);
    isRecording = true;
    seconds     = 0;
 
    document.getElementById('btnRecord').classList.add('recording');
    document.getElementById('micIcon').innerHTML =
      `<rect x="6" y="6" width="12" height="12" rx="2" fill="#ff3d5a" stroke="none"/>`;
    document.getElementById('recLabel').textContent    = 'Grabando...';
    document.getElementById('recSublabel').textContent = 'Habla de forma natural frente al micrófono';
    document.getElementById('recStatusBadge').textContent = '● REC';
    document.getElementById('recStatusBadge').style.color = 'var(--red)';
    document.getElementById('btnAnalyze').disabled = true;
 
    timerInterval = setInterval(() => {
      seconds++;
      const m = String(Math.floor(seconds / 60)).padStart(2, '0');
      const s = String(seconds % 60).padStart(2, '0');
      document.getElementById('timerDisplay').textContent = `${m}:${s}`;
    }, 1000);
 
    drawLiveWave();
 
  } catch (err) {
    alert('No se pudo acceder al micrófono. Permite el acceso en tu navegador.');
  }
}
 
function stopRecording() {
  if (!mediaRecorder) return;
  mediaRecorder.stop();
  mediaRecorder.stream.getTracks().forEach(t => t.stop());
  isRecording  = false;
  hasRecording = true;
 
  clearInterval(timerInterval);
  cancelAnimationFrame(animFrameId);
 
  document.getElementById('btnRecord').classList.remove('recording');
  document.getElementById('micIcon').innerHTML =
    `<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0014 0M12 19v3M8 22h8"/>`;
  document.getElementById('micIcon').setAttribute('stroke', '#00e5c8');
  document.getElementById('recLabel').textContent    = 'Grabación Completa';
  document.getElementById('recSublabel').textContent =
    `Duración: ${document.getElementById('timerDisplay').textContent} — Listo para analizar`;
  document.getElementById('recStatusBadge').textContent = 'GRABADO';
  document.getElementById('recStatusBadge').style.color = 'var(--green)';
  document.getElementById('btnAnalyze').disabled = false;
 
  const demoWave = Array.from({ length: 300 }, (_, i) =>
    128 + 50 * Math.sin(i * 0.2) * Math.exp(-((i - 150) ** 2) / 5000) +
    20 * Math.sin(i * 0.8) + Math.random() * 10 - 5
  );
  drawPlaybackWave(demoWave);
  resetQuality();
}
 
 
// ================================================================
// SECCIÓN 5 — ANÁLISIS (DEMO + PRODUCCIÓN)
// ================================================================
 
async function analyzeVoice() {
  if (!hasRecording) return;
  document.getElementById('analyzingOverlay').classList.add('visible');
  document.getElementById('btnAnalyze').disabled = true;
 
  /* ── PRODUCCIÓN: enviar audio al backend Python ────────────────
  const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
  const formData  = new FormData();
  formData.append('audio', audioBlob, 'recording.webm');
  try {
    const response = await fetch('http://localhost:5000/analyze', {
      method: 'POST', body: formData
    });
    const data = await response.json();
    displayResults(data.features, data.diagnosis);
  } catch (err) {
    alert('Error conectando al backend. Asegúrate de que main.py esté corriendo.');
  } finally {
    document.getElementById('analyzingOverlay').classList.remove('visible');
  }
  ──────────────────────────────────────────────────────────────── */
 
  // ── DEMO: simulación local
  setTimeout(() => {
    const features  = simulateMLExtraction();
    const diagnosis = runExpertSystem(features);
    displayResults(features, diagnosis);
    document.getElementById('analyzingOverlay').classList.remove('visible');
  }, 2200);
}
 
 
// ================================================================
// SECCIÓN 6 — SIMULACIÓN ML (DEMO)
// ================================================================
 
function simulateMLExtraction() {
  return {
    pitch:         Math.random() * 140 + 80,
    speed:         Math.random() * 4   + 1.5,
    pauses:        Math.floor(Math.random() * 10),
    pauseDuration: Math.random() * 1.8,
    energy:        Math.random() * 0.1 + 0.01,
    toneVariation: Math.random() * 80  + 15,
    jitter:        Math.random() * 5,
    shimmer:       Math.random() * 6,
    specCentroid:  Math.random() * 3000 + 1000,
    zcr:           Math.random() * 0.12 + 0.01,
  };
}
 
 
// ================================================================
// SECCIÓN 7 — SISTEMA EXPERTO JS (6 ESTADOS)
// ================================================================
 
function runExpertSystem(f) {
  const scores = { fatiga: 0, estres: 0, ansiedad: 0, tristeza: 0, calma: 0, enojo: 0 };
  const activeRules = { fatiga: [], estres: [], ansiedad: [], tristeza: [], calma: [], enojo: [] };

  // FATIGA — voz muy baja, lenta, apagada
  if (f.pitch < 100)                              { scores.fatiga += 30; activeRules.fatiga.push('rFatiga1'); }
  if (f.pauseDuration > 1.2)                      { scores.fatiga += 25; activeRules.fatiga.push('rFatiga1'); }
  if (f.energy < 0.02)                            { scores.fatiga += 30; activeRules.fatiga.push('rFatiga2'); }
  if (f.speed < 2.5)                              { scores.fatiga += 25; activeRules.fatiga.push('rFatiga2'); }
  if (f.toneVariation < 25)                       { scores.fatiga += 20; activeRules.fatiga.push('rFatiga3'); }

  // ESTRÉS — habla muy rápida, jitter alto, pocas pausas
  if (f.speed > 5.5)                              { scores.estres += 30; activeRules.estres.push('rEstres1'); }
  if (f.jitter > 3.5)                             { scores.estres += 25; activeRules.estres.push('rEstres2'); }
  if (f.shimmer > 4.0)                            { scores.estres += 20; activeRules.estres.push('rEstres2'); }
  if (f.pauses < 2 && f.speed > 4.5)             { scores.estres += 25; activeRules.estres.push('rEstres3'); }
  if (f.toneVariation > 90 && f.speed > 4.5)     { scores.estres += 20; activeRules.estres.push('rEstres3'); }

  // ANSIEDAD — voz temblorosa, ZCR alta, habla irregular
  if (f.jitter > 2.5 && f.shimmer > 3.0)         { scores.ansiedad += 30; activeRules.ansiedad.push('rAnsiedad1'); }
  if (f.zcr > 0.10)                               { scores.ansiedad += 25; activeRules.ansiedad.push('rAnsiedad2'); }
  if (f.speed > 4.0 && f.pauses < 2)             { scores.ansiedad += 20; activeRules.ansiedad.push('rAnsiedad1'); }
  if (f.toneVariation > 85 && f.energy < 0.05)   { scores.ansiedad += 25; activeRules.ansiedad.push('rAnsiedad2'); }

  // TRISTEZA — voz muy lenta, baja, pausas excesivas
  if (f.pitch < 115 && f.energy < 0.03)          { scores.tristeza += 35; activeRules.tristeza.push('rTristeza1'); }
  if (f.speed < 2.8)                              { scores.tristeza += 30; activeRules.tristeza.push('rTristeza1'); }
  if (f.pauses > 6)                               { scores.tristeza += 20; activeRules.tristeza.push('rTristeza2'); }
  if (f.toneVariation < 30)                       { scores.tristeza += 20; activeRules.tristeza.push('rTristeza2'); }

  // CALMA — parámetros equilibrados y estables
  if (f.pitch >= 110 && f.pitch <= 180)           { scores.calma += 20; activeRules.calma.push('rCalma1'); }
  if (f.speed >= 2.5 && f.speed <= 5.0)          { scores.calma += 20; activeRules.calma.push('rCalma1'); }
  if (f.jitter < 2.0 && f.shimmer < 3.0)         { scores.calma += 30; activeRules.calma.push('rCalma2'); }
  if (f.energy >= 0.02 && f.energy <= 0.08)      { scores.calma += 15; activeRules.calma.push('rCalma2'); }
  if (f.toneVariation >= 30 && f.toneVariation <= 80) { scores.calma += 15; activeRules.calma.push('rCalma2'); }

  // ENOJO — pitch Y energía extremos al mismo tiempo
  if (f.pitch > 220 && f.energy > 0.08)          { scores.enojo += 40; activeRules.enojo.push('rEnojo1'); }
  if (f.shimmer > 5.0)                            { scores.enojo += 25; activeRules.enojo.push('rEnojo2'); }
  if (f.specCentroid > 3500 && f.energy > 0.07)  { scores.enojo += 25; activeRules.enojo.push('rEnojo2'); }
  if (f.speed > 5.0 && f.pauses < 2 && f.energy > 0.07) { scores.enojo += 20; activeRules.enojo.push('rEnojo1'); }

  // Normalizar
  for (const k in scores) scores[k] = Math.min(scores[k], 100);

  // Si calma está cerca del mejor estado, gana calma
  const bestState = Object.keys(scores).reduce((a, b) => scores[a] > scores[b] ? a : b);
  const bestScore = scores[bestState];
  if (bestState !== 'calma' && bestScore - scores['calma'] < 15) {
    return buildResult(scores, 'calma', scores['calma'], activeRules);
  }

  const stateLabels = {
    fatiga:   'Fatiga Detectada',
    estres:   'Estrés Detectado',
    ansiedad: 'Ansiedad Detectada',
    tristeza: 'Tristeza Detectada',
    calma:    'Calma / Relajado',
    enojo:    'Enojo Detectado',
  };

  return buildResult(
    scores,
    bestScore > 35 ? bestState : 'calma',
    bestScore > 35 ? bestScore : scores['calma'],
    activeRules,
    stateLabels
  );
}

function buildResult(scores, state, confidence, activeRules, labels) {
  const stateLabels = labels || {
    fatiga:   'Fatiga Detectada',
    estres:   'Estrés Detectado',
    ansiedad: 'Ansiedad Detectada',
    tristeza: 'Tristeza Detectada',
    calma:    'Calma / Relajado',
    enojo:    'Enojo Detectado',
  };
  return {
    main:        stateLabels[state] || 'Estado Normal / Calma',
    confidence:  confidence,
    scores,
    activeRules: {
      fatiga:   [...new Set(activeRules.fatiga)],
      estres:   [...new Set(activeRules.estres)],
      ansiedad: [...new Set(activeRules.ansiedad)],
      tristeza: [...new Set(activeRules.tristeza)],
      calma:    [...new Set(activeRules.calma)],
      enojo:    [...new Set(activeRules.enojo)],
    }
  };
}
 
// ================================================================
// SECCIÓN 8 — MOSTRAR RESULTADOS
// ================================================================
 
const STATE_META = {
  'Fatiga Detectada':    { key: 'fatiga',   emoji: '😴', color: 'var(--yellow)', sub: 'Indicadores de fatiga vocal detectados.' },
  'Estrés Detectado':    { key: 'estres',   emoji: '🔥', color: 'var(--red)',    sub: 'Parámetros acústicos sugieren activación por estrés.' },
  'Ansiedad Detectada':  { key: 'ansiedad', emoji: '😰', color: 'var(--warn)',   sub: 'Inestabilidad vocal y habla acelerada detectadas.' },
  'Tristeza Detectada':  { key: 'tristeza', emoji: '😢', color: 'var(--accent2)', sub: 'Voz apagada, lenta y con muchas pausas.' },
  'Calma / Relajado':    { key: 'calma',    emoji: '😌', color: 'var(--accent)', sub: 'Parámetros vocales en rangos de calma.' },
  'Enojo Detectado':     { key: 'enojo',    emoji: '😠', color: 'var(--red)',    sub: 'Alta energía vocal, pitch elevado y tensión detectada.' },
  'Estado Normal':       { key: 'calma',    emoji: '✅', color: 'var(--green)',  sub: 'Los parámetros vocales están dentro del rango normal.' },
};
 
const RECOMMENDATIONS = {
  'Fatiga Detectada':   ['🛌 Toma un descanso de al menos 20 minutos', '💧 Hidrátate bien, la voz seca intensifica la fatiga', '🎵 Escucha música tranquila y evita hablar por un rato'],
  'Estrés Detectado':   ['🌬️ Practica respiración diafragmática (4-7-8)', '🚶 Sal a caminar 10 minutos al aire libre', '📵 Desconéctate de pantallas por 30 minutos'],
  'Ansiedad Detectada': ['🧘 Intenta una meditación guiada de 5 minutos', '✍️ Escribe en un diario lo que estás sintiendo', '📞 Habla con alguien de confianza sobre tus preocupaciones'],
  'Tristeza Detectada': ['☀️ Busca luz natural o sal al exterior', '🤝 Conéctate con alguien cercano, no estés solo', '🎨 Realiza una actividad creativa o que disfrutes'],
  'Calma / Relajado':   ['✨ ¡Excelente estado! Mantén tu rutina actual', '📝 Aprovecha este momento para tareas que requieren concentración', '🌿 Este es buen momento para practicar mindfulness'],
  'Enojo Detectado':    ['🥊 Haz ejercicio físico para liberar tensión', '🌊 Respira profundo antes de responder o actuar', '⏸️ Toma una pausa de la situación que te genera enojo'],
  'Estado Normal':      ['👍 Parámetros normales detectados', '💪 Mantén hábitos saludables de sueño y ejercicio', '🔄 Puedes volver a analizar más tarde para comparar'],
};
 
function displayResults(f, d) {
  document.getElementById('emptyState').style.display    = 'none';
  document.getElementById('resultContent').style.display = 'block';
 
  const meta = STATE_META[d.main] || STATE_META['Estado Normal'];
 
  // Diagnóstico principal
  document.getElementById('mainDiagnosis').textContent = `${meta.emoji} ${d.main}`;
  document.getElementById('mainDiagnosis').style.color = meta.color;
  document.getElementById('mainSub').textContent       = meta.sub;
 
  // Métricas acústicas
  document.getElementById('mPitch').textContent   = f.pitch.toFixed(0)         + ' Hz';
  document.getElementById('mSpeed').textContent   = f.speed.toFixed(1)         + ' syl/s';
  document.getElementById('mPauses').textContent  = f.pauses                   + ' pausas';
  document.getElementById('mEnergy').textContent  = f.energy.toFixed(2);
  document.getElementById('mTone').textContent    = '±' + f.toneVariation.toFixed(0) + ' Hz';
  document.getElementById('mJitter').textContent  = f.jitter.toFixed(1)        + '%';
 
  document.getElementById('mPitchBar').style.width   = Math.min((f.pitch / 300) * 100, 100) + '%';
  document.getElementById('mSpeedBar').style.width   = Math.min((f.speed / 7)   * 100, 100) + '%';
  document.getElementById('mPausesBar').style.width  = Math.min((f.pauses / 10) * 100, 100) + '%';
  document.getElementById('mEnergyBar').style.width  = Math.min(f.energy * 1000, 100)        + '%';
  document.getElementById('mToneBar').style.width    = Math.min((f.toneVariation / 100) * 100, 100) + '%';
  document.getElementById('mJitterBar').style.width  = Math.min((f.jitter / 5)  * 100, 100) + '%';
 
  // Barras de los 6 estados
  setTimeout(() => {
    const s = d.scores;
    ['fatiga','estres','ansiedad','tristeza','calma','enojo'].forEach(k => {
      const bar  = document.getElementById('bar_' + k);
      const conf = document.getElementById('conf_' + k);
      if (bar)  bar.style.width      = s[k] + '%';
      if (conf) conf.textContent     = s[k] + '%';
    });
  }, 100);
 
  // Etiquetas de nivel para cada estado
  const setTag = (id, val) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = val >= 60 ? 'ALTO' : val >= 30 ? 'MEDIO' : 'BAJO';
    el.className   = 'diag-tag ' + (val >= 60 ? 'tag-high' : val >= 30 ? 'tag-med' : 'tag-low');
  };
  setTag('tagFatiga',   d.scores.fatiga);
  setTag('tagEstres',   d.scores.estres);
  setTag('tagAnsiedad', d.scores.ansiedad);
  setTag('tagTristeza', d.scores.tristeza);
  setTag('tagCalma',    d.scores.calma);
  setTag('tagEnojo',    d.scores.enojo);
 
  // Bordes de cards activas
  const cardMap = {
    fatiga:   { id: 'cardFatiga',   cls: 'active-fatigue' },
    estres:   { id: 'cardEstres',   cls: 'active-stress'  },
    ansiedad: { id: 'cardAnsiedad', cls: 'active-anxiety' },
    tristeza: { id: 'cardTristeza', cls: 'active-sadness' },
    calma:    { id: 'cardCalma',    cls: 'active-calm'    },
    enojo:    { id: 'cardEnojo',    cls: 'active-anger'   },
  };
  Object.entries(cardMap).forEach(([k, v]) => {
    const el = document.getElementById(v.id);
    if (el) el.className = 'diagnosis-card' + (d.scores[k] >= 50 ? ' ' + v.cls : '');
  });
 
  // Reglas activas
  ['rFatiga1','rFatiga2','rFatiga3'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.fatiga.includes(r) ? ' active' : '');
  });
  ['rEstres1','rEstres2','rEstres3'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.estres.includes(r) ? ' active' : '');
  });
  ['rAnsiedad1','rAnsiedad2'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.ansiedad.includes(r) ? ' active' : '');
  });
  ['rTristeza1','rTristeza2'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.tristeza.includes(r) ? ' active' : '');
  });
  ['rCalma1','rCalma2'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.calma.includes(r) ? ' active' : '');
  });
  ['rEnojo1','rEnojo2'].forEach(r => {
    const el = document.getElementById(r);
    if (el) el.className = 'rule-item' + (d.activeRules.enojo.includes(r) ? ' active' : '');
  });
 
  // Feature chips
  document.querySelectorAll('.feat-chip').forEach(c => {
    c.className = 'feat-chip ' + (Math.random() > 0.4 ? 'detected' : '');
  });
 
  // Recomendaciones
  showRecommendations(d.main, lastFaceResult);
 
  // Guardar en historial
  saveToHistory(f, d);
 
  // Botón → Nueva Grabación
  const btn = document.getElementById('btnAnalyze');
  btn.disabled = false;
  btn.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/>
    </svg>
    NUEVA GRABACIÓN
  `;
  btn.onclick = resetAll;
}
 
 
// ================================================================
// SECCIÓN 9 — RECOMENDACIONES
// ================================================================
 
function showRecommendations(voiceDiag, faceExp) {
  const panel = document.getElementById('recommendationsPanel');
  const list  = document.getElementById('recList');
  list.innerHTML = '';

  // ── Score combinado voz (70%) + cara (30%) ────────────────
  let combinedDiag = voiceDiag;
  let faceNote     = null;

  if (faceExp) {
    const sorted   = Object.entries(faceExp).sort((a, b) => b[1] - a[1]);
    const topFace  = sorted[0][0];
    const topScore = sorted[0][1];

    const faceToState = {
      happy:     'Calma / Relajado',
      neutral:   'Calma / Relajado',
      sad:       'Tristeza Detectada',
      angry:     'Enojo Detectado',
      fearful:   'Ansiedad Detectada',
      disgusted: 'Estrés Detectado',
      surprised: 'Ansiedad Detectada',
    };

    const faceDiag = faceToState[topFace] || voiceDiag;
    const emojiMap = { happy:'😊', sad:'😢', angry:'😠', fearful:'😨', disgusted:'🤢', surprised:'😲', neutral:'😐' };

    if (topScore > 0.5 && faceDiag !== voiceDiag) {
      // Cara y voz no coinciden → nota de discrepancia
      faceNote = `👁 Tu expresión facial muestra ${emojiMap[topFace]} ${topFace} (${(topScore*100).toFixed(0)}%) mientras tu voz indica ${voiceDiag}`;
    } else if (topScore > 0.5 && faceDiag === voiceDiag) {
      faceNote = `✔ Expresión facial ${emojiMap[topFace]} ${topFace} confirma el diagnóstico de voz (confianza: ${(topScore*100).toFixed(0)}%)`;
    }

    // Si cara y voz coinciden con alta confianza, aumentar certeza
    // Si no coinciden, mostrar diagnóstico combinado
    if (topScore > 0.6 && faceDiag !== voiceDiag) {
      combinedDiag = voiceDiag; // voz tiene más peso (70%)
    }
  }

  // ── Diagnóstico combinado visible ─────────────────────────
  const combinedBox = document.getElementById('combinedDiagBox');
  if (combinedBox) {
    const meta = STATE_META[combinedDiag] || STATE_META['Estado Normal'];
    combinedBox.textContent = `${meta.emoji} Diagnóstico combinado: ${combinedDiag}`;
    combinedBox.style.color = meta.color;
  }

  // ── Tips ──────────────────────────────────────────────────
  const tips = [...(RECOMMENDATIONS[voiceDiag] || RECOMMENDATIONS['Estado Normal'])];
  if (faceNote) tips.push(faceNote);

  tips.forEach(tip => {
    const li = document.createElement('div');
    li.className   = 'rec-item';
    li.textContent = tip;
    list.appendChild(li);
  });

  panel.style.display = 'block';
}
 
// ================================================================
// SECCIÓN 10 — HISTORIAL DE SESIONES
// ================================================================
 
function saveToHistory(features, diagnosis) {
  const entry = {
    id:        Date.now(),
    timestamp: new Date().toLocaleString('es-PE'),
    main:      diagnosis.main,
    confidence: diagnosis.confidence,
    scores:    diagnosis.scores,
    duration:  document.getElementById('timerDisplay').textContent,
    faceExp:   lastFaceResult
      ? Object.entries(lastFaceResult).sort((a, b) => b[1] - a[1])[0][0]
      : null,
  };
 
  sessionHistory.unshift(entry);
  if (sessionHistory.length > 20) sessionHistory.pop();
 
  renderHistory();
 
  // Preguntar si guardar en localStorage
  askSaveSession(entry);
}
 
function askSaveSession(entry) {
  const modal = document.getElementById('saveModal');
  modal.style.display = 'flex';
 
  document.getElementById('btnSaveYes').onclick = () => {
    const stored = JSON.parse(localStorage.getItem('voxdiag_history') || '[]');
    stored.unshift(entry);
    if (stored.length > 50) stored.pop();
    localStorage.setItem('voxdiag_history', JSON.stringify(stored));
    modal.style.display = 'none';
    showToast('✔ Sesión guardada en el historial permanente');
  };
 
  document.getElementById('btnSaveNo').onclick = () => {
    modal.style.display = 'none';
    showToast('Sesión guardada solo en memoria (se borrará al cerrar)');
  };
}
 
function loadLocalHistory() {
  try {
    const stored = JSON.parse(localStorage.getItem('voxdiag_history') || '[]');
    // Merging: agregar los que no estén ya en sesión
    const ids = new Set(sessionHistory.map(e => e.id));
    stored.forEach(e => { if (!ids.has(e.id)) sessionHistory.push(e); });
    sessionHistory.sort((a, b) => b.id - a.id);
    renderHistory();
  } catch (e) {
    console.warn('No se pudo cargar historial local:', e);
  }
}
 
function clearLocalHistory() {
  if (!confirm('¿Borrar todo el historial guardado permanentemente?')) return;
  localStorage.removeItem('voxdiag_history');
  sessionHistory = [];
  renderHistory();
  showToast('Historial borrado');
}
 
function renderHistory() {
  const container = document.getElementById('historyList');
  const empty     = document.getElementById('historyEmpty');
  if (!sessionHistory.length) {
    container.innerHTML = '';
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';
  const meta = STATE_META;
  container.innerHTML = sessionHistory.map(e => {
    const m   = meta[e.main] || meta['Estado Normal'];
    const face = e.faceExp ? ` · 👤 ${e.faceExp}` : '';
    return `
      <div class="history-item">
        <div class="history-main" style="color:${m.color}">${m.emoji} ${e.main}</div>
        <div class="history-meta">${e.timestamp} · ${e.duration}${face}</div>
        <div class="history-bar">
          ${Object.entries(e.scores).map(([k, v]) =>
            `<div class="hbar-seg" title="${k}: ${v}%" style="width:${Math.max(v,2)}%;background:${getStateColor(k)};opacity:${v > 0 ? 1 : 0.15}"></div>`
          ).join('')}
        </div>
      </div>`;
  }).join('');
}
 
function getStateColor(key) {
  const map = {
    fatiga: '#ffd600', estres: '#ff3d5a', ansiedad: '#ff6b35',
    tristeza: '#00a8ff', calma: '#00e5c8', enojo: '#ff3d5a'
  };
  return map[key] || '#5a8090';
}
 
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent    = msg;
  t.style.opacity  = '1';
  t.style.bottom   = '32px';
  setTimeout(() => { t.style.opacity = '0'; t.style.bottom = '16px'; }, 3000);
}
 
 
// ================================================================
// SECCIÓN 11 — RESET
// ================================================================
 
function resetAll() {
  hasRecording = false;
  seconds      = 0;
 
  document.getElementById('timerDisplay').textContent      = '00:00';
  document.getElementById('recLabel').textContent          = 'Presiona para Grabar';
  document.getElementById('recSublabel').textContent       = 'Habla durante al menos 5 segundos para mejores resultados';
  document.getElementById('recStatusBadge').textContent    = 'EN ESPERA';
  document.getElementById('recStatusBadge').style.color    = 'var(--text-dim)';
  document.getElementById('emptyState').style.display      = 'block';
  document.getElementById('resultContent').style.display   = 'none';
  document.getElementById('recommendationsPanel').style.display = 'none';
 
  const btn = document.getElementById('btnAnalyze');
  btn.disabled = true;
  btn.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
    </svg>
    ANALIZAR CON SISTEMA EXPERTO
  `;
  btn.onclick = analyzeVoice;
 
  ['mPitch','mSpeed','mPauses','mEnergy','mTone','mJitter'].forEach(id => {
    document.getElementById(id).textContent = '—';
  });
  ['mPitchBar','mSpeedBar','mPausesBar','mEnergyBar','mToneBar','mJitterBar'].forEach(id => {
    document.getElementById(id).style.width = '0%';
  });
  document.querySelectorAll('.feat-chip').forEach(c => c.className = 'feat-chip');
 
  resetQuality();
  drawIdle();
}
 
 
// ── Inicialización ───────────────────────────────────────────
drawIdle();
loadLocalHistory();
