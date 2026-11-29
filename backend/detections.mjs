export function normalizeDetections(results, { targetClass, confidence, imageWidth, imageHeight }) {
  const detections = [];
  const expectedClass = targetClass.toLowerCase();

  for (const item of results) {
    const className = String(item.name ?? item.class_name ?? '');
    const score = Number(item.confidence ?? item.score ?? 0);
    if (className.toLowerCase() !== expectedClass || !Number.isFinite(score) || score < confidence) continue;

    const box = item.box ?? item.xyxy ?? item;
    const coordinates = (Array.isArray(box)
      ? box.slice(0, 4)
      : [box.x1, box.y1, box.x2, box.y2]
    ).map(Number);
    if (coordinates.length !== 4 || !coordinates.every(Number.isFinite)) continue;

    const isNormalized = coordinates.every((value) => value >= 0 && value <= 1);
    if (!isNormalized && (!(imageWidth > 0) || !(imageHeight > 0))) return null;

    const normalized = isNormalized
      ? coordinates
      : [
          coordinates[0] / imageWidth,
          coordinates[1] / imageHeight,
          coordinates[2] / imageWidth,
          coordinates[3] / imageHeight,
        ];
    const clipped = normalized.map((value) => Math.max(0, Math.min(1, value)));
    if (clipped[2] <= clipped[0] || clipped[3] <= clipped[1]) continue;

    detections.push({ class_name: className, confidence: score, box: clipped });
  }

  return detections.sort((a, b) => b.confidence - a.confidence);
}
