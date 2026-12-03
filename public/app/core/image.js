// Read a photo chosen from the device or taken with the rear camera, then
// downscale it in the browser so uploads stay small (and fast on mobile data).
// Returns a JPEG data URL; rejects with a friendly message.
const MAX_BYTES = 5 * 1024 * 1024;

export function readImageFile(file, { max = 1000, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No photo selected.'));
      return;
    }
    if (!/^image\//.test(file.type)) {
      reject(new Error('Please choose a JPG, PNG or WebP photo.'));
      return;
    }
    if (file.size > MAX_BYTES) {
      reject(new Error('That photo is over 5 MB. Choose a smaller one.'));
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        URL.revokeObjectURL(url);
        reject(new Error('That photo could not be processed. Try another one.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That photo could not be read. Try a JPG, PNG or WebP file.'));
    };
    img.src = url;
  });
}
