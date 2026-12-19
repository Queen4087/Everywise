import { BadRequestException } from '@nestjs/common';

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB

export interface VerifiedFileInfo {
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  extension: 'jpg' | 'png' | 'pdf';
}

/**
 * Inspect actual binary magic bytes (never trust client-supplied extension or Content-Type).
 * Matches SECURITY.md Section 1 file upload verification rules.
 */
export function verifyDocumentMagicBytes(buffer: Buffer): VerifiedFileInfo {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestException({
      errorCode: 'DOCUMENT_EMPTY',
      message: 'Uploaded file is empty.',
    });
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException({
      errorCode: 'DOCUMENT_TOO_LARGE',
      message: 'Maximum allowed file size is 10 MB.',
    });
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // PDF: %PDF-
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: 'application/pdf', extension: 'pdf' };
  }

  throw new BadRequestException({
    errorCode: 'DOCUMENT_UNSUPPORTED_FORMAT',
    message: 'Only genuine JPEG, PNG, and PDF files are permitted.',
  });
}

export function sanitizeOriginalFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? 'receipt';
  return base.replace(/[^\w.\- ]/g, '_').slice(0, 200) || 'receipt';
}
