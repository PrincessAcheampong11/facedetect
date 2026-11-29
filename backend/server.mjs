import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { normalizeDetections } from './detections.mjs';

const app = express();
const port = Number(process.env.PORT || 8000);
const modelUrl = process.env.ULTRALYTICS_MODEL_URL || process.env.ULTRALYTIC_MODEL_URL || '';
const apiKey = process.env.ULTRALYTICS_API_KEY || process.env.ULTRALYTIC_API_KEY || '';
const targetClass = (process.env.TARGET_CLASS || 'princess').trim();
const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES || 4 * 1024 * 1024);
const defaultAllowedOrigins = [
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://localhost:8082',
  'http://127.0.0.1:8082',
  'http://localhost:19006',
  'http://127.0.0.1:19006',
];
const allowedOrigins = (process.env.CLIENT_ORIGINS || defaultAllowedOrigins.join(','))
  .split(',').map((origin) => origin.trim()).filter(Boolean);

app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('This web origin is not allowed by CLIENT_ORIGINS.'));
  },
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type'],
}));
app.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxUploadBytes, files: 1 },
  fileFilter(_request, file, callback) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(new Error('Upload a JPEG, PNG, or WebP image.'));
    }
    callback(null, true);
  },
});

app.get('/health', (_request, response) => {
  const configured = Boolean(modelUrl && apiKey);
  response.json({
    ok: true,
    configured,
    target_class: targetClass,
    message: configured ? null : 'Add ULTRALYTIC_MODEL_URL and ULTRALYTIC_API_KEY to backend/.env.',
  });
});

app.post('/predict', upload.single('file'), async (request, response) => {
  if (!modelUrl || !apiKey) {
    return response.status(503).json({ detail: 'Configure ULTRALYTIC_MODEL_URL and ULTRALYTIC_API_KEY in backend/.env.' });
  }
  if (!request.file) return response.status(400).json({ detail: 'Choose an image to detect.' });

  const confidence = Number(request.body.confidence ?? 0.25);
  if (!Number.isFinite(confidence) || confidence < 0.01 || confidence > 1) {
    return response.status(400).json({ detail: 'Confidence must be between 0.01 and 1.0.' });
  }

  try {
    const form = new FormData();
    form.append('file', new Blob([request.file.buffer], { type: request.file.mimetype }), request.file.originalname || 'image.jpg');
    form.append('conf', String(confidence));
    form.append('iou', '0.5');
    form.append('imgsz', '640');
    form.append('normalize', 'true');
    form.append('decimals', '5');

    const upstream = await fetch(modelUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const raw = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = raw.detail || raw.message || raw.error?.message || `Ultralytics returned HTTP ${upstream.status}.`;
      const status = [400, 401, 404, 413, 429].includes(upstream.status) ? upstream.status : 502;
      return response.status(status).json({ detail });
    }

    const imageResult = raw.images?.[0] || raw;
    const results = Array.isArray(imageResult.results)
      ? imageResult.results
      : Array.isArray(raw.results)
        ? raw.results
        : Array.isArray(raw.predictions)
          ? raw.predictions
          : null;
    if (!imageResult || !Array.isArray(results)) {
      return response.status(502).json({ detail: 'The Ultralytics response did not contain object detections.' });
    }
    const shape = Array.isArray(imageResult.shape)
      ? imageResult.shape
      : Array.isArray(raw.shape)
        ? raw.shape
        : null;
    const firstPositiveDimension = (...values) => values
      .map(Number)
      .find((value) => Number.isFinite(value) && value > 0) || 0;
    const imageHeight = firstPositiveDimension(shape?.[0], imageResult.height, raw.height, request.body.image_height);
    const imageWidth = firstPositiveDimension(shape?.[1], imageResult.width, raw.width, request.body.image_width);
    const detections = normalizeDetections(results, {
      targetClass,
      confidence,
      imageWidth,
      imageHeight,
    });
    if (!detections) {
      return response.status(502).json({ detail: 'The model returned pixel coordinates without image dimensions.' });
    }

    return response.json({
      target_class: targetClass,
      image_width: imageWidth,
      image_height: imageHeight,
      detections,
    });
  } catch (error) {
    const message = error?.name === 'TimeoutError'
      ? 'The Ultralytics request timed out. Try again.'
      : 'Could not reach the configured Ultralytics endpoint. Check the URL and server connection.';
    return response.status(502).json({ detail: message });
  }
});

app.use((error, _request, response, _next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    return response.status(413).json({ detail: `Image exceeds the ${Math.round(maxUploadBytes / (1024 * 1024))} MB upload limit.` });
  }
  const status = error.message?.startsWith('Upload a JPEG') ? 415 : 400;
  return response.status(status).json({ detail: error.message || 'Request failed.' });
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Princess Detector API listening on port ${port}`);
});
