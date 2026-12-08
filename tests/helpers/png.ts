import { deflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

export interface PngSpec {
  width: number;
  height: number;
  channels?: 3 | 4;
  pixels: readonly number[];
}

export function encodePng(spec: PngSpec): Uint8Array {
  const channels = spec.channels ?? 4;
  const expected = spec.width * spec.height * channels;
  if (spec.pixels.length !== expected) {
    throw new Error(`Expected ${expected} pixel values, received ${spec.pixels.length}`);
  }

  const stride = spec.width * channels;
  const raw = Buffer.alloc(spec.height * (stride + 1));
  for (let row = 0; row < spec.height; row += 1) {
    const rowOffset = row * (stride + 1);
    raw[rowOffset] = 0;
    for (let column = 0; column < stride; column += 1) {
      raw[rowOffset + 1 + column] = spec.pixels[row * stride + column] ?? 0;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(spec.width, 0);
  ihdr.writeUInt32BE(spec.height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return new Uint8Array(
    Buffer.concat([
      SIGNATURE,
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

export function solidPng(
  width: number,
  height: number,
  color: readonly [number, number, number] | readonly [number, number, number, number],
  channels: 3 | 4 = color.length as 3 | 4,
): Uint8Array {
  const pixels: number[] = [];
  for (let index = 0; index < width * height; index += 1) {
    pixels.push(...color);
  }
  return encodePng({ width, height, channels, pixels });
}
