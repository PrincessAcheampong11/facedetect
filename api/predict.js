function readEnv(keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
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

function buildUltralyticsRequest(modelUrl, apiKey, fileBlob, fileName, confidence) {
  const form = new FormData();
  form.append('file', fileBlob, fileName);
  form.append('conf', String(confidence));
  form.append('iou', '0.45');
  form.append('imgsz', '640');

  const isHubModelLink = /hub\.ultralytics\.com\/models\//i.test(modelUrl);
  const isLegacyHubApi = /predict\.ultralytics\.com|api\.ultralytics\.com/i.test(modelUrl);

  if (isHubModelLink) {
    form.append('model', modelUrl);
    return {
      url: 'https://predict.ultralytics.com',
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  if (isLegacyHubApi) {
    return {
      url: modelUrl,
      headers: { 'x-api-key': apiKey },
      body: form,
    };
  }

  // Ultralytics Platform dedicated endpoint (e.g. https://...run.app/predict)
  const cleanUrl = modelUrl.replace(/\/$/, '');
  const endpointUrl = /\/predict$/i.test(cleanUrl) ? cleanUrl : `${cleanUrl}/predict`;

  return {
    url: endpointUrl,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ detail: 'Method not allowed.' });
  }

  const modelUrl = readEnv([
    'ULTRALYTICS_MODEL_URL',
    'ULTRA_MODEL_URL',
    'ultralytics-model-url',
    'ultralytice-model-url',
  ]);
  const apiKey = readEnv([
    'ULTRALYTICS_API_KEY',
    'ULTRA_API_KEY',
    'ultralytics-api-key',
  ]);
  const targetClass = readEnv(['TARGET_CLASS']) || 'Princess';

  if (!modelUrl || !apiKey) {
    return res.status(503).json({
      detail: 'Server is missing ULTRALYTICS_MODEL_URL or ULTRALYTICS_API_KEY.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawBase64 = String(body.imageBase64 || '');
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() : rawBase64;

    if (!cleanBase64) {
      return res.status(400).json({ detail: 'No image data was received.' });
    }

    const mimeType = String(body.mimeType || 'image/jpeg');
    const fileName = String(body.fileName || 'photo.jpg');
    const confidence = Math.max(0.01, Math.min(0.99, Number(body.confidence) || 0.25));
    const clientWidth = Number(body.imageWidth) || 0;
    const clientHeight = Number(body.imageHeight) || 0;

    const imageBuffer = Buffer.from(cleanBase64, 'base64');
    const fileBlob = new Blob([imageBuffer], { type: mimeType });

    const upstreamReq = buildUltralyticsRequest(
      modelUrl,
      apiKey,
      fileBlob,
      fileName,
      confidence
    );

    const upstreamRes = await fetch(upstreamReq.url, {
      method: 'POST',
      headers: upstreamReq.headers,
      body: upstreamReq.body,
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
        detail: `Ultralytics API error (${upstreamRes.status}): ${
          payload?.message || payload?.detail || rawText.slice(0, 240)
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

    // Ultralytics returns shape as [height, width]
    const shape = Array.isArray(firstImage?.shape) ? firstImage.shape : null;
    const imageHeight = Number(shape?.[0] ?? payload?.imageHeight ?? payload?.height ?? clientHeight);
    const imageWidth = Number(shape?.[1] ?? payload?.imageWidth ?? payload?.width ?? clientWidth);

    const detections = normalizeDetections(rawResults, {
      targetClass,
      confidence,
      imageWidth,
      imageHeight,
    });

    if (detections === null) {
      return res.status(400).json({
        detail: 'Image dimensions were missing for pixel bounding boxes.',
      });
    }

    return res.status(200).json({
      detections,
      count: detections.length,
      target_class: targetClass,
    });
  } catch (error) {
    return res.status(502).json({
      detail: error instanceof Error ? error.message : 'Failed to process detection request.',
    });
  }
}