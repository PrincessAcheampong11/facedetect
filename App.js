const CONFIDENCE_OPTIONS = [0.25, 0.5, 0.75];
const MAX_UPLOAD_DIMENSION = 1280;

const state = {
  file: null,
  imageUrl: '',
  confidence: 0.25,
  detections: null,
  loading: false,
  error: '',
  targetClass: 'Princess',
  modelReady: false,
  checkingService: true,
  serviceMessage: 'Checking detector…',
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

async function checkHealth() {
  state.checkingService = true;
  state.serviceMessage = 'Checking detector…';
  render();

  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.detail || 'Detector service is unavailable.');
    }
    state.targetClass = data?.target_class || 'Princess';
    state.modelReady = Boolean(data?.configured);
    state.serviceMessage =
      data?.message ||
      (state.modelReady
        ? `Ultralytics endpoint configured · ${state.targetClass}`
        : 'Ultralytics endpoint is not configured.');
  } catch {
    state.modelReady = false;
    state.serviceMessage = 'Could not reach /api/health. Verify deployment and try again.';
  } finally {
    state.checkingService = false;
    render();
  }
}

function setSelectedFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    state.error = 'Please choose a valid JPEG, PNG, or WebP image.';
    render();
    return;
  }

  if (state.imageUrl) {
    URL.revokeObjectURL(state.imageUrl);
  }

  state.file = file;
  state.imageUrl = URL.createObjectURL(file);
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
  state.detections = null;
  state.error = '';
  fileInput.value = '';
  cameraInput.value = '';
  render();
}

function prepareImagePayload(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      const scale = Math.min(1, MAX_UPLOAD_DIMENSION / Math.max(naturalW, naturalH));
      const width = Math.max(1, Math.round(naturalW * scale));
      const height = Math.max(1, Math.round(naturalH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      const base64 = dataUrl.split(',')[1];
      resolve({
        imageBase64: base64,
        mimeType: 'image/jpeg',
        fileName: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg',
        imageWidth: width,
        imageHeight: height,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image.'));
    };

    img.src = objectUrl;
  });
}

async function runDetection() {
  if (!state.file || state.loading) return;

  state.loading = true;
  state.error = '';
  state.detections = null;
  render();

  try {
    const payload = await prepareImagePayload(state.file);

    const response = await fetch('/api/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        confidence: state.confidence,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.detail || `Detection failed (${response.status}).`);
    }

    state.detections = Array.isArray(data?.detections) ? data.detections : [];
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

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });
}

fileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) setSelectedFile(e.target.files[0]);
});
cameraInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) setSelectedFile(e.target.files[0]);
});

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

function renderBoxesMarkup() {
  if (!state.detections?.length) return '';
  return state.detections
    .map((item) => {
      const [x1, y1, x2, y2] = item.box;
      const leftPct = (x1 * 100).toFixed(3);
      const topPct = (y1 * 100).toFixed(3);
      const widthPct = Math.max(0.2, (x2 - x1) * 100).toFixed(3);
      const heightPct = Math.max(0.2, (y2 - y1) * 100).toFixed(3);
      const labelTop = y1 < 0.08 ? '0px' : '-24px';
      const label = `${escapeHtml(item.class_name)} ${(item.confidence * 100).toFixed(0)}%`;

      return `
        <div
          class="box"
          style="left:${leftPct}%;top:${topPct}%;width:${widthPct}%;height:${heightPct}%;"
        >
          <span class="box-label" style="top:${labelTop};">${label}</span>
        </div>
      `;
    })
    .join('');
}

function render() {
  const highest = state.detections?.[0];
  const safeTarget = escapeHtml(state.targetClass);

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

      ${state.installHelp ? `<div class="install-help">${escapeHtml(state.installHelp)}</div>` : ''}

      <h1 class="title">Find the ${safeTarget} class</h1>
      <p class="subtitle">Choose or take a photo. The detector will mark each matching object with a box.</p>

      <div class="status-row">
        <span class="status-dot ${state.modelReady ? 'ready' : ''}"></span>
        <span class="status-text">${escapeHtml(state.serviceMessage)}</span>
        <button type="button" class="retry-btn" id="retryBtn" ${state.checkingService ? 'disabled' : ''}>
          ${state.checkingService ? 'Checking…' : 'Retry'}
        </button>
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
              <img src="${state.imageUrl}" alt="Selected photo" />
              ${renderBoxesMarkup()}
            </div>
          `
          : `
            <div class="dropzone" id="dropzone">
              <div class="drop-icon">＋</div>
              <div class="drop-title">Click or drop an image to begin</div>
              <div class="drop-hint">JPEG, PNG, or WebP · resized automatically for fast upload</div>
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
        ${state.loading ? 'Detecting…' : `Detect ${safeTarget}`}
      </button>

      ${state.error ? `<div class="error-text">${escapeHtml(state.error)}</div>` : ''}

      ${
        state.detections
          ? `
            <div class="result-card">
              <div class="result-title">
                ${
                  state.detections.length
                    ? `${state.detections.length} detection${state.detections.length === 1 ? '' : 's'} found`
                    : `No ${safeTarget} detected`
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
        Images are sent through your private detector endpoint for analysis and are not saved by this app. Use Clear photo to remove the image and results from this screen.
      </p>
    </div>
  `;

  root.querySelector('#installBtn')?.addEventListener('click', handleInstall);
  root.querySelector('#retryBtn')?.addEventListener('click', checkHealth);
  root.querySelector('#choosePhotoBtn')?.addEventListener('click', () => fileInput.click());
  root.querySelector('#useCameraBtn')?.addEventListener('click', () => cameraInput.click());
  root.querySelector('#clearPhotoBtn')?.addEventListener('click', clearSelectedFile);
  root.querySelector('#detectBtn')?.addEventListener('click', runDetection);

  const dropzone = root.querySelector('#dropzone');
  if (dropzone) {
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragging');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragging');
      if (e.dataTransfer?.files?.[0]) setSelectedFile(e.dataTransfer.files[0]);
    });
  }

  root.querySelectorAll('.threshold-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.confidence = Number(btn.getAttribute('data-conf'));
      render();
    });
  });
}

checkHealth();