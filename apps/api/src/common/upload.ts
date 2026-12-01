import { BadRequestException } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { randomToken } from './utils';

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
];

/**
 * Secure image upload: size limit, magic-byte sniffing (ignores client mime/filename),
 * random server-side filename, stored outside source tree, served as static file.
 */
export function saveImage(file: Express.Multer.File | undefined, folder: 'avatars' | 'logos'): string {
  if (!file) throw new BadRequestException('No file uploaded (field name: "file")');
  if (file.size > config.maxUploadBytes) throw new BadRequestException(`File too large (max ${Math.round(config.maxUploadBytes / 1024)} KB)`);
  const sig = SIGNATURES.find((s) => s.test(file.buffer));
  if (!sig) throw new BadRequestException('Only PNG, JPEG or WEBP images are allowed');
  const dir = path.join(config.uploadDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${randomToken(16)}.${sig.ext}`;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return `/uploads/${folder}/${name}`;
}

export const uploadOptions = { limits: { fileSize: 5 * 1024 * 1024, files: 1 } };
