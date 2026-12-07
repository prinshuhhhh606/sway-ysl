const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024;
const MAX_DIMENSION = 1600;

export async function compressImageFile(file: File): Promise<File> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error(`${file.name}: Only JPG, PNG, and WebP images are supported.`);
  }
  if (file.size > MAX_ORIGINAL_BYTES) {
    throw new Error(`${file.name}: Image must be under 15 MB before compression.`);
  }

  // Skip re-encoding tiny files under 180 KB
  if (file.size <= 180 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
          const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const targetMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        const ext = targetMime === 'image/webp' ? '.webp' : '.jpg';
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^/.]+$/, '');
            resolve(new File([blob], `${baseName}${ext}`, { type: targetMime }));
          },
          targetMime,
          0.82
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}
