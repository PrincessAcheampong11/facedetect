function readEnv(names) {
  const entries = Object.entries(process.env);
  for (const name of names) {
    const target = name.toLowerCase();
    for (const [key, val] of entries) {
      if (key.replace(/^\uFEFF/, '').trim().toLowerCase() === target) {
        if (typeof val === 'string' && val.trim()) {
          return val.trim();
        }
      }
    }
  }
  return '';
}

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
    const coords = rawCoords.map(Number);

    if (coords.length !== 4 || !coords.every(Number.isFinite)) continue;

    const isNormalized = coords.every((v) => v >= 0 && v <= 1);
    if (!isNormalized && (!(imageWidth > 0) || !(imageHeight > 0))) {
      return null;
    }

    const normalized = isNormalized
      ? coords
      : [
          coords[0] / imageWidth,
          coords[1] / imageHeight,
          coords[2] / imageWidth,
          coords[3] / imageHeight,
        ];

    const clipped = normalized.map((v) => Math.max(0, Math.min(1, v)));
    if (clipped[2] <= clipped[0] || clipped[3] <= clipped[1]) continue;

    detections.push({
      class_name: className,
      confidence: score,
      box: clipped,
    });
  }

  return detections.sort((a, b) => b.confidence - a.confidence);
}

function buildUpstreamRequest(modelUrl, apiKey, blob, fileName, confidence) {
  const form = new FormData();
  form.append('file', blob, fileName);
  form.append('conf', String(confidence));
  form.append('iou', '0.45');
  form.append('imgsz', '640');

  if (/hub\.ultralytics\.com\/models\//i.test(modelUrl)) {
    form.append('model', modelUrl);
    return {
      url: 'https://predict.ultralytics.com',
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  if (/predict\.ultralytics\.com|api\.ultralytics\.com/i.test(modelUrl)) {
    return {
      url: modelUrl,
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  const clean = modelUrl.replace(/\/$/, '');
  const endpoint = /\/predict$/i.test(clean) ? clean : `${clean}/predict`;
  return {
    url: endpoint,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const modelUrl = readEnv([
    'ULTRALYTICS_MODEL_URL',
    'EXPO_PUBLIC_ULTRALYTICS_MODEL_URL',
    'ULTRALYTICS_API_URL',
    'ULTRA_MODEL_URL',
    'MODEL_URL',
    'ultralytics-model-url',
    'ultralytice-model-url',
  ]);
  const apiKey = readEnv([
    'ULTRALYTICS_API_KEY',
    'EXPO_PUBLIC_ULTRALYTICS_API_KEY',
    'ULTRA_API_KEY',
    'API_KEY',
    'ultralytics-api-key',
  ]);
  const targetClass = readEnv(['TARGET_CLASS']) || 'Princess';

  if (req.method === 'GET') {
    const missing = [];
    if (!modelUrl) missing.push('ULTRALYTICS_MODEL_URL');
    if (!apiKey) missing.push('ULTRALYTICS_API_KEY');
    const configured = missing.length === 0;

    return res.status(200).json({
      ok: true,
      configured,
      target_class: targetClass,
      message: configured
        ? `Ready · Detecting ${targetClass}`
        : `Missing: ${missing.join(' and ')}`,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed.' });
  }

  if (!modelUrl || !apiKey) {
    const missing = [];
    if (!modelUrl) missing.push('ULTRALYTICS_MODEL_URL');
    if (!apiKey) missing.push('ULTRALYTICS_API_KEY');
    return res.status(503).json({
      detail: `Missing ${missing.join(' and ')} in environment variables.`,
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawBase64 = String(body.imageBase64 || '');
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() : rawBase64;

    if (!cleanBase64) {
      return res.status(400).json({ detail: 'No image received.' });
    }

    const mimeType = String(body.mimeType || 'image/jpeg');
    const fileName = String(body.fileName || 'photo.jpg');
    const confidence = Math.max(0.01, Math.min(0.99, Number(body.confidence) || 0.25));
    const clientW = Number(body.imageWidth) || 0;
    const clientH = Number(body.imageHeight) || 0;

    const buffer = Buffer.from(cleanBase64, 'base64');
    const blob = new Blob([buffer], { type: mimeType });
    const upstream = buildUpstreamRequest(modelUrl, apiKey, blob, fileName, confidence);

    const upstreamRes = await fetch(upstream.url, {
      method: 'POST',
      headers: upstream.headers,
      body: upstream.body,
    });

    const rawText = await upstreamRes.text();
    let payload = {};
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = { message: rawText };
    }

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).json({
        detail: `Ultralytics error (${upstreamRes.status}): ${
          payload?.message || payload?.detail || rawText.slice(0, 220)
        }`,
      });
    }

    const firstImage = Array.isArray(payload?.images) ? payload.images[0] : null;
    const rawResults = Array.isArray(payload)
      ? payload
      : firstImage?.results ??
        payload?.results ??
        payload?.detections ??
        payload?.predictions ??
        payload?.data ??
        [];

    const shape = Array.isArray(firstImage?.shape) ? firstImage.shape : null;
    const imageHeight = Number(shape?.[0] ?? payload?.imageHeight ?? payload?.height ?? clientH);
    const imageWidth = Number(shape?.[1] ?? payload?.imageWidth ?? payload?.width ?? clientW);

    const detections = normalizeDetections(rawResults, {
      targetClass,
      confidence,
      imageWidth,
      imageHeight,
    });

    if (detections === null) {
      return res.status(400).json({
        detail: 'Missing image dimensions for pixel bounding boxes.',
      });
    }

    return res.status(200).json({
      detections,
      count: detections.length,
      target_class: targetClass,
    });
  } catch (err) {
    return res.status(502).json({
      detail: err instanceof Error ? err.message : 'Detection request failed.',
    });
  }
}