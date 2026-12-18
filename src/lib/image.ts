/**
 * Reads a photo (from the camera or photo library) and shrinks it to a JPEG small enough
 * to keep on the phone and put in a PDF: at most `maxSide` pixels on its longest side.
 */
export function shrinkPhoto(file: File, maxSide = 1600, quality = 0.72): Promise<{ image: string; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff'; // JPEG has no transparency
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ image: c.toDataURL('image/jpeg', quality), w: c.width, h: c.height });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo couldn’t be read. Try another one.')); };
    img.src = url;
  });
}
