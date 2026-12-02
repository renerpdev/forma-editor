import { siteImageByteLimit } from '../shared/siteMediaReferences';

export const imageFileTypes = 'image/png,image/jpeg,image/webp,image/gif,image/avif';

export async function readImageFile(file: File): Promise<string> {
  if (!imageFileTypes.split(',').includes(file.type) || !file.size || file.size > siteImageByteLimit) {
    throw new Error('Sube una imagen PNG, JPG, WebP, GIF o AVIF de hasta 1,5 MB.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('No se pudo leer la imagen.'));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}
