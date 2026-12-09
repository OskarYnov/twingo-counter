/**
 * Compresse et redimensionne une photo mobile côté client avant upload :
 * une photo iPhone/Android de 5 Mo passe à ~150 Ko en WebP/JPEG (max 1280px).
 * Économise ~95% de bande passante mobile et accélère l'envoi sur la route.
 */
export async function compressImageFile(file, { maxSide = 1280, quality = 0.78 } = {}) {
  const bitmap = await loadImageBitmap(file);
  const { width, height } = bitmap;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close?.();

  // Préfère WebP si supporté, sinon JPEG
  const webpBlob = await canvasToBlob(canvas, "image/webp", quality);
  if (webpBlob && webpBlob.type === "image/webp") {
    return {
      blob: webpBlob,
      filename: "twingo.webp",
      previewUrl: URL.createObjectURL(webpBlob),
      originalBytes: file.size,
      compressedBytes: webpBlob.size,
    };
  }

  const jpegBlob = await canvasToBlob(canvas, "image/jpeg", quality);
  return {
    blob: jpegBlob,
    filename: "twingo.jpg",
    previewUrl: URL.createObjectURL(jpegBlob),
    originalBytes: file.size,
    compressedBytes: jpegBlob.size,
  };
}

async function loadImageBitmap(file) {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // Fallback HTMLImageElement
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}
