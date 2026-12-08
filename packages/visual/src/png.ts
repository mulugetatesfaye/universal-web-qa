import { inflateSync } from 'node:zlib';
import { ExecutionError } from '@uwqa/shared';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 100_000_000;

export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface PixelComparison {
  status: 'match' | 'mismatch' | 'size-mismatch';
  diffPixels: number;
  diffRatio: number;
}

export interface ComparePngOptions {
  threshold: number;
  pixelTolerance?: number;
}

interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

function readUInt32(buffer: Buffer, offset: number): number {
  return buffer.readUInt32BE(offset);
}

function parseHeader(data: Buffer): PngHeader {
  if (data.length < 33) throw new ExecutionError('PNG is too short');
  if (!data.subarray(0, 8).equals(PNG_SIGNATURE)) throw new ExecutionError('Not a PNG image');
  const length = readUInt32(data, 8);
  if (length !== 13 || data.toString('ascii', 12, 16) !== 'IHDR') {
    throw new ExecutionError('PNG is missing a valid IHDR chunk');
  }
  const width = readUInt32(data, 16);
  const height = readUInt32(data, 20);
  const bitDepth = data[24] ?? 0;
  const colorType = data[25] ?? 0;
  const compression = data[26] ?? 0;
  const filter = data[27] ?? 0;
  const interlace = data[28] ?? 0;
  if (width === 0 || height === 0) throw new ExecutionError('PNG has invalid dimensions');
  if (width * height > MAX_PIXELS) throw new ExecutionError('PNG exceeds the maximum supported pixel count');
  if (bitDepth !== 8) throw new ExecutionError(`Unsupported PNG bit depth ${bitDepth}; only 8-bit PNGs are supported`);
  if (colorType !== 2 && colorType !== 6) {
    throw new ExecutionError(`Unsupported PNG color type ${colorType}; only RGB and RGBA PNGs are supported`);
  }
  if (compression !== 0 || filter !== 0) throw new ExecutionError('Unsupported PNG compression or filter method');
  if (interlace !== 0) throw new ExecutionError('Interlaced PNGs are not supported');
  return { width, height, bitDepth, colorType, interlace };
}

function concatIdat(data: Buffer): Buffer {
  const parts: Buffer[] = [];
  let offset = 8;
  while (offset + 12 <= data.length) {
    const length = readUInt32(data, offset);
    if (length > data.length - offset - 12) throw new ExecutionError('PNG chunk exceeds file length');
    const type = data.toString('ascii', offset + 4, offset + 8);
    const chunk = data.subarray(offset + 8, offset + 8 + length);
    if (type === 'IDAT') parts.push(chunk);
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (parts.length === 0) throw new ExecutionError('PNG has no image data');
  return Buffer.concat(parts);
}

function paeth(left: number, above: number, upperLeft: number): number {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
  if (aboveDistance <= upperLeftDistance) return above;
  return upperLeft;
}

function unfilter(raw: Buffer, header: PngHeader): Buffer {
  const bytesPerPixel = header.colorType === 6 ? 4 : 3;
  const stride = header.width * bytesPerPixel;
  const expected = header.height * (stride + 1);
  if (raw.length < expected) throw new ExecutionError('PNG image data is truncated');
  const output = Buffer.alloc(header.height * stride);
  for (let row = 0; row < header.height; row += 1) {
    const filter = raw[row * (stride + 1)] ?? 0;
    const source = row * (stride + 1) + 1;
    const target = row * stride;
    const above = (row - 1) * stride;
    for (let column = 0; column < stride; column += 1) {
      const value = raw[source + column] ?? 0;
      const left = column >= bytesPerPixel ? (output[target + column - bytesPerPixel] ?? 0) : 0;
      const up = row > 0 ? (output[above + column] ?? 0) : 0;
      const upperLeft = row > 0 && column >= bytesPerPixel ? (output[above + column - bytesPerPixel] ?? 0) : 0;
      let reconstructed: number;
      switch (filter) {
        case 0:
          reconstructed = value;
          break;
        case 1:
          reconstructed = value + left;
          break;
        case 2:
          reconstructed = value + up;
          break;
        case 3:
          reconstructed = value + Math.floor((left + up) / 2);
          break;
        case 4:
          reconstructed = value + paeth(left, up, upperLeft);
          break;
        default:
          throw new ExecutionError(`Unsupported PNG filter type ${filter}`);
      }
      output[target + column] = reconstructed & 0xff;
    }
  }
  return output;
}

export function decodePng(contents: Uint8Array): DecodedPng {
  const data = Buffer.from(contents);
  const header = parseHeader(data);
  const inflated = inflateSync(concatIdat(data));
  const pixels = unfilter(inflated, header);
  const bytesPerPixel = header.colorType === 6 ? 4 : 3;
  if (bytesPerPixel === 4) {
    return { width: header.width, height: header.height, rgba: new Uint8Array(pixels) };
  }

  const rgba = new Uint8Array(header.width * header.height * 4);
  for (let index = 0, output = 0; index < pixels.length; index += 3, output += 4) {
    rgba[output] = pixels[index] ?? 0;
    rgba[output + 1] = pixels[index + 1] ?? 0;
    rgba[output + 2] = pixels[index + 2] ?? 0;
    rgba[output + 3] = 255;
  }
  return { width: header.width, height: header.height, rgba };
}

export function comparePngs(
  current: Uint8Array,
  baseline: Uint8Array,
  options: ComparePngOptions,
): PixelComparison {
  const currentImage = decodePng(current);
  const baselineImage = decodePng(baseline);
  if (currentImage.width !== baselineImage.width || currentImage.height !== baselineImage.height) {
    return {
      status: 'size-mismatch',
      diffPixels: currentImage.width * currentImage.height,
      diffRatio: 1,
    };
  }

  const tolerance = Math.max(0, Math.min(255, options.pixelTolerance ?? 16));
  let diffPixels = 0;
  for (let index = 0; index < currentImage.rgba.length; index += 4) {
    const currentAlpha = currentImage.rgba[index + 3] ?? 0;
    const baselineAlpha = baselineImage.rgba[index + 3] ?? 0;
    const differs =
      Math.abs((currentImage.rgba[index] ?? 0) - (baselineImage.rgba[index] ?? 0)) > tolerance ||
      Math.abs((currentImage.rgba[index + 1] ?? 0) - (baselineImage.rgba[index + 1] ?? 0)) > tolerance ||
      Math.abs((currentImage.rgba[index + 2] ?? 0) - (baselineImage.rgba[index + 2] ?? 0)) > tolerance ||
      Math.abs(currentAlpha - baselineAlpha) > tolerance;
    if (differs) diffPixels += 1;
  }

  const totalPixels = currentImage.width * currentImage.height;
  const diffRatio = totalPixels === 0 ? 0 : diffPixels / totalPixels;
  return {
    status: diffRatio <= options.threshold ? 'match' : 'mismatch',
    diffPixels,
    diffRatio,
  };
}
