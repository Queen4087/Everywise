import { BadRequestException } from '@nestjs/common';
import { sanitizeOriginalFilename, verifyDocumentMagicBytes } from './documents.utils';

describe('documents.utils (Security & Magic-Byte Verification)', () => {
  it('accepts genuine JPEG, PNG, and PDF magic bytes', () => {
    expect(verifyDocumentMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toEqual({
      mimeType: 'image/jpeg',
      extension: 'jpg',
    });
    expect(
      verifyDocumentMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])),
    ).toEqual({
      mimeType: 'image/png',
      extension: 'png',
    });
    expect(verifyDocumentMagicBytes(Buffer.from('%PDF-1.7\n...'))).toEqual({
      mimeType: 'application/pdf',
      extension: 'pdf',
    });
  });

  it('rejects disguised executable or script payloads even if named .jpg/.pdf', () => {
    expect(() => verifyDocumentMagicBytes(Buffer.from('#!/bin/bash\nrm -rf /'))).toThrow(
      BadRequestException,
    );
    expect(() => verifyDocumentMagicBytes(Buffer.from('<script>alert(1)</script>'))).toThrow(
      BadRequestException,
    );
  });

  it('sanitizes path traversal characters from original filenames', () => {
    expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('receipt 2026#1.jpg')).toBe('receipt 2026_1.jpg');
  });
});
