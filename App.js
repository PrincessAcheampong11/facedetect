const CONFIDENCE_OPTIONS = [0.25, 0.5, 0.75];

const cfg = window.__PRINCESS_CONFIG__ || {};
const MODEL_URL = String(cfg.modelUrl || '').trim();
const API_KEY = String(cfg.apiKey || '').trim();
const TARGET_CLASS = String(cfg.targetClass || 'Princess').trim() || 'Princess';

function normalizeDetections(results, { targetClass, confidence, imageWidth, imageHeight }) {
  const detections = [];
  const expectedClass = String(targetClass || '').toLowerCase();

  for (const item of Array.isArray(results) ? results : []) {
    const className = String(item?.name ?? item?.class_name ?? '');
    const score = Number(item?.confidence ?? item?.score ?? 0);
    if (
      className.toLowerCase() !== expectedClass ||
      !Number.isFinite(score) ||
      score < confidence
    ) {
      continue;
    }

    const box = item?.box ?? item?.xyxy ?? item;
    const rawCoords = Array.isArray(box)
      ? box.slice(0, 4)
      : [box?.x1, box?.y1, box?.x2, box?.y2];
    const coordinates = rawCoords.map(Number);

    if (coordinates.length !== 4 || !coordinates.every(Number.isFinite)) {
      continue;
    }

    const isNormalized = coordinates.every((value) => value >= 0 && value <= 1);
    if (!isNormalized && (!(imageWidth > 0) || !(imageHeight > 0))) {
      return null;
    }

    const normalized = isNormalized
      ? coordinates
      : [
          coordinates[0] / imageWidth,
          coordinates[1] / imageHeight,
          coordinates[2] / imageWidth,
          coordinates[3] / imageHeight,
        ];

    const clipped = normalized.map((value) => Math.max(0, Math.min(1, value)));
    if (clipped[2] <= clipped[0] || clipped[3] <= clipped[1]) {
      continue;
    }

    detections.push({
      class_name: className,
      confidence: score,
      box: clipped,
    });
  }

  return detections.sort((a, b) => b.confidence - a.confidence);
}

const state = {
  file: null,
  imageUrl: '',
  imageWidth: 0,
  imageHeight: 0,
  confidence: 0.25,
  detections: null,
  loading: false,
  error: '',
  installPrompt: window.__pwaInstallPrompt || null,
  installHelp: '',
  isInstalled:
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true,
};

const root = document.getElementById('root');

const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.accept = 'image/jpeg,image/png,image/webp';
fileInput.className = 'hidden-input';

const cameraInput = document.createElement('input');
cameraInput.type = 'file';
cameraInput.accept = 'image/*';
cameraInput.capture = 'environment';
cameraInput.className = 'hidden-input';

function setSelectedFile(file) {
  if (!file) return;
  if (state.imageUrl) {
    URL.revokeObjectURL(state.imageUrl);
  }
  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    state.imageWidth = img.naturalWidth || 0;
    state.imageHeight = img.naturalHeight || 0;
    render();
  };
  img.src = objectUrl;

  state.file = file;
  state.imageUrl = objectUrl;
  state.detections = null;
  state.error = '';
  render();
}

function clearSelectedFile() {
  if (state.imageUrl) {
    URL.revokeObjectURL(state.imageUrl);
  }
  state.file = null;
  state.imageUrl = '';
  state.imageWidth = 0;
  state.imageHeight = 0;
  state.detections = null;
  state.error = '';
  fileInput.value = '';
  cameraInput.value = '';
  render();
}

async function runDetection() {
  if (!state.file || state.loading) return;
  if (!MODEL_URL || !API_KEY) {
    state.error = 'Set modelUrl and apiKey in public/index.html first.';
    render();
    return;
  }

  state.loading = true;
  state.error = '';
  state.detections = null;
  render();

  try {
    const formData = new FormData();
    formData.append('file', state.file, state.file.name || 'image.jpg');
    formData.append('conf', String(state.confidence));

    const response = await fetch(MODEL_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
      },
      body: formData,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.detail || data?.message || `Detection failed (${response.status}).`);
    }

    const rawResults = Array.isArray(data)
      ? data
      : data?.results ?? data?.detections ?? data?.predictions ?? [];

    const normalized = normalizeDetections(rawResults, {
      targetClass: TARGET_CLASS,
      confidence: state.confidence,
      imageWidth: Number(data?.imageWidth ?? data?.width ?? state.imageWidth),
      imageHeight: Number(data?.imageHeight ?? data?.height ?? state.imageHeight),
    });

    if (normalized === null) {
      throw new Error('Image dimensions are required to normalize pixel bounding boxes.');
    }

    state.detections = normalized;
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Could not reach the detector.';
  } finally {
    state.loading = false;
    render();
  }
}

async function handleInstall() {
  state.installHelp = '';
  if (state.isInstalled) return;

  if (state.installPrompt) {
    try {
      await state.installPrompt.prompt();
      const choice = await state.installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        state.isInstalled = true;
      } else {
        state.installHelp = 'Installation was cancelled.';
      }
    } catch {
      state.installHelp = 'Use your browser menu to install the app.';
    } finally {
      state.installPrompt = null;
      window.__pwaInstallPrompt = null;
      render();
    }
    return;
  }

  const ua = window.navigator.userAgent;
  const isAppleMobile =
    /iPhone|iPad|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  state.installHelp = isAppleMobile
    ? 'To install on iPhone or iPad, tap Share in Safari, then choose Add to Home Screen.'
    : 'Open your browser menu and choose Install app or Add to Home screen.';
  render();
}

fileInput.addEventListener('change', (e) => setSelectedFile(e.target.files?.[0]));
cameraInput.addEventListener('change', (e) => setSelectedFile(e.target.files?.[0]));

window.addEventListener('princess:installprompt', (e) => {
  state.installPrompt = e.detail;
  render();
});

window.addEventListener('princess:appinstalled', () => {
  state.isInstalled = true;
  state.installPrompt = null;
  state.installHelp = '';
  render();
});

function render() {
  const isConfigured = Boolean(MODEL_URL && API_KEY);
  const highest = state.detections?.[0];

  root.innerHTML = `
    <div class="shell">
      <div class="topline">
        <div class="brand-identity">
          <div class="brand-mark">P</div>
          <div class="brand-name">Princess Detector</div>
        </div>
        <button type="button" class="install-btn" id="installBtn" ${state.isInstalled ? 'disabled' : ''}>
          ${state.isInstalled ? 'Installed' : 'Install app'}
        </button>
      </div>

      ${state.installHelp ? `<div class="install-help">${state.installHelp}</div>` : ''}

      <h1 class="title">Find the ${TARGET_CLASS} class</h1>
      <p class="subtitle">Choose or take a photo. The detector will mark each matching object with a box.</p>

      <div class="status-row">
        <span class="status-dot ${isConfigured ? 'ready' : ''}"></span>
        <span class="status-text">
          ${
            isConfigured
              ? `Direct model endpoint configured · ${TARGET_CLASS}`
              : 'Model endpoint not configured yet (set modelUrl and apiKey in public/index.html)'
          }
        </span>
      </div>

      <div class="actions">
        <button type="button" class="secondary-btn" id="choosePhotoBtn">Choose a photo</button>
        <button type="button" class="secondary-btn" id="useCameraBtn">Use camera</button>
        ${
          state.file
            ? `<button type="button" class="secondary-btn" id="clearPhotoBtn" ${state.loading ? 'disabled' : ''}>Clear photo</button>`
            : ''
        }
      </div>

      ${
        state.imageUrl
          ? `
            <div class="preview" id="previewBox">
              <img src="${state.imageUrl}" alt="Selected photo" id="previewImg" />
            </div>
          `
          : `
            <div class="dropzone" id="dropzone">
              <div class="drop-icon">＋</div>
              <div class="drop-title">Add an image to begin</div>
              <div class="drop-hint">JPEG, PNG, or WebP · up to 4 MB</div>
            </div>
          `
      }

      <div class="threshold-section">
        <div class="section-label">Minimum confidence</div>
        <div class="threshold-options">
          ${CONFIDENCE_OPTIONS.map(
            (val) => `
              <button
                type="button"
                class="threshold-btn ${state.confidence === val ? 'selected' : ''}"
                data-conf="${val}"
              >
                ${Math.round(val * 100)}%
              </button>
            `
          ).join('')}
        </div>
      </div>

      <button type="button" class="primary-btn" id="detectBtn" ${!state.file || state.loading ? 'disabled' : ''}>
        ${state.loading ? 'Detecting…' : `Detect ${TARGET_CLASS}`}
      </button>

      ${state.error ? `<div class="error-text">${state.error}</div>` : ''}

      ${
        state.detections
          ? `
            <div class="result-card">
              <div class="result-title">
                ${
                  state.detections.length
                    ? `${state.detections.length} detection${state.detections.length === 1 ? '' : 's'} found`
                    : `No ${TARGET_CLASS} detected`
                }
              </div>
              <div class="result-detail">
                ${
                  highest
                    ? `Highest confidence: ${(highest.confidence * 100).toFixed(1)}%`
                    : 'Try another image or lower the confidence setting.'
                }
              </div>
            </div>
          `
          : ''
      }

      <p class="privacy-note">
        Images are sent directly to your configured detector API for analysis and are not saved by this app. Use Clear photo to remove the image and results from this screen.
      </p>
    </div>
  `;

  root.querySelector('#installBtn')?.addEventListener('click', handleInstall);
  root.querySelector('#choosePhotoBtn')?.addEventListener('click', () => fileInput.click());
  root.querySelector('#useCameraBtn')?.addEventListener('click', () => cameraInput.click());
  root.querySelector('#clearPhotoBtn')?.addEventListener('click', clearSelectedFile);
  root.querySelector('#dropzone')?.addEventListener('click', () => fileInput.click());
  root.querySelector('#detectBtn')?.addEventListener('click', runDetection);

  root.querySelectorAll('.threshold-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.confidence = Number(btn.getAttribute('data-conf'));
      render();
    });
  });

  const previewBox = root.querySelector('#previewBox');
  const previewImg = root.querySelector('#previewImg');
  if (previewBox && previewImg && state.detections?.length) {
    const drawBoxes = () => {
      previewBox.querySelectorAll('.box').forEach((el) => el.remove());
      const width = previewImg.clientWidth;
      const height = previewImg.clientHeight;
      if (!width || !height) return;

      state.detections.forEach((item) => {
        const [x1, y1, x2, y2] = item.box;
        const left = x1 * width;
        const top = y1 * height;
        const boxW = Math.max(1, (x2 - x1) * width);
        const boxH = Math.max(1, (y2 - y1) * height);

        const boxEl = document.createElement('div');
        boxEl.className = 'box';
        boxEl.style.left = `${left}px`;
        boxEl.style.top = `${top}px`;
        boxEl.style.width = `${boxW}px`;
        boxEl.style.height = `${boxH}px`;

        const labelEl = document.createElement('span');
        labelEl.className = 'box-label';
        labelEl.style.top = top < 24 ? '0px' : '-24px';
        labelEl.textContent = `${item.class_name} ${(item.confidence * 100).toFixed(0)}%`;

        boxEl.appendChild(labelEl);
        previewBox.appendChild(boxEl);
      });
    };

    if (previewImg.complete) {
      drawBoxes();
    } else {
      previewImg.addEventListener('load', drawBoxes, { once: true });
    }
  }
}

render();