/**
 * Byte-level encoding checks for archived Markdown content.
 *
 * Only UTF-8 (with or without BOM) is supported for lossless archiving;
 * UTF-16/UTF-32 BOMs and invalid UTF-8 byte sequences are rejected so that
 * no content is silently corrupted by `Buffer.toString('utf8')`.
 */

import { ValidationError, type ErrorLocation } from '../errors.ts';

export const SUPPORTED_ENCODINGS = ['utf-8'] as const;
export type SupportedEncoding = (typeof SUPPORTED_ENCODINGS)[number];

/** A decoded file with its normalized text and line-start offsets. */
export interface DecodedContent {
  encoding: SupportedEncoding;
  text: string;
  hasBom: boolean;
  /** Byte offset of the first line of each 1-based line (index 0 = line 1). */
  lineByteOffsets: number[];
}

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF16LE_BOM = Buffer.from([0xff, 0xfe]);
const UTF16BE_BOM = Buffer.from([0xfe, 0xff]);
const UTF32LE_BOM = Buffer.from([0xff, 0xfe, 0x00, 0x00]);
const UTF32BE_BOM = Buffer.from([0x00, 0x00, 0xfe, 0xff]);

/** Strict UTF-8 validation using the WHATWG TextDecoder API. */
export function isUtf8(bytes: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Detect known unsupported BOMs and return their label, or null. */
export function detectUnsupportedBom(bytes: Buffer): string | null {
  if (bytes.subarray(0, 4).equals(UTF32LE_BOM)) return 'UTF-32LE';
  if (bytes.subarray(0, 4).equals(UTF32BE_BOM)) return 'UTF-32BE';
  if (bytes.subarray(0, 2).equals(UTF16LE_BOM)) return 'UTF-16LE';
  if (bytes.subarray(0, 2).equals(UTF16BE_BOM)) return 'UTF-16BE';
  return null;
}

/**
 * Verify that `bytes` is valid UTF-8 (BOM allowed) and return normalized text.
 * Throws `UNSUPPORTED_ENCODING` with the offending byte offset on failure.
 */
export function decodeUtf8(bytes: Buffer, location: ErrorLocation = {}): DecodedContent {
  const bom = detectUnsupportedBom(bytes);
  if (bom) {
    throw new ValidationError(
      'UNSUPPORTED_ENCODING',
      `Unsupported encoding "${bom}"; expected UTF-8`,
      {
        ...location,
        line: 1,
        details: { expected: 'utf-8', actual: bom },
      },
    );
  }

  const hasBom = bytes.subarray(0, 3).equals(UTF8_BOM);
  const payload = hasBom ? bytes.subarray(3) : bytes;
  if (!isUtf8(payload)) {
    const offset = findFirstInvalidUtf8Offset(payload);
    throw new ValidationError(
      'UNSUPPORTED_ENCODING',
      `Invalid UTF-8 byte sequence at byte offset ${offset}`,
      {
        ...location,
        line: lineNumberForByteOffset(payload, offset),
        details: { expected: 'utf-8', actual: 'invalid-utf8', byteOffset: offset },
      },
    );
  }

  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(payload);
  const text = decoded.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return {
    encoding: 'utf-8',
    text,
    hasBom,
    lineByteOffsets: buildLineByteOffsets(payload),
  };
}

/** Compute the 1-based line number for a byte offset inside a UTF-8 buffer. */
export function lineNumberForByteOffset(bytes: Buffer, offset: number): number {
  let line = 1;
  const limit = Math.min(offset, bytes.length);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0x0a) line += 1;
  }
  return line;
}

/** Return the 1-based line number of a substring index in normalized text. */
export function lineNumberForTextIndex(text: string, index: number): number {
  let line = 1;
  const limit = Math.min(Math.max(index, 0), text.length);
  for (let i = 0; i < limit; i += 1) {
    if (text.charCodeAt(i) === 0x0a) line += 1;
  }
  return line;
}

/** Locate the first byte that cannot start a valid UTF-8 sequence. */
function findFirstInvalidUtf8Offset(bytes: Buffer): number {
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      i += 1;
      continue;
    }
    let length = 0;
    let minSecond = 0x80;
    let maxSecond = 0xbf;
    if (b0 >= 0xc2 && b0 <= 0xdf) length = 2;
    else if (b0 === 0xe0) { length = 3; minSecond = 0xa0; }
    else if (b0 >= 0xe1 && b0 <= 0xec) length = 3;
    else if (b0 === 0xed) { length = 3; maxSecond = 0x9f; }
    else if (b0 >= 0xee && b0 <= 0xef) length = 3;
    else if (b0 === 0xf0) { length = 4; minSecond = 0x90; }
    else if (b0 >= 0xf1 && b0 <= 0xf3) length = 4;
    else if (b0 === 0xf4) { length = 4; maxSecond = 0x8f; }
    else return i;

    if (i + length > bytes.length) return i;
    const b1 = bytes[i + 1];
    if (b1 < minSecond || b1 > maxSecond) return i + 1;
    for (let j = 2; j < length; j += 1) {
      const bj = bytes[i + j];
      if (bj < 0x80 || bj > 0xbf) return i + j;
    }
    i += length;
  }
  return bytes.length;
}

function buildLineByteOffsets(bytes: Buffer): number[] {
  const offsets = [0];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x0a) offsets.push(i + 1);
  }
  return offsets;
}
