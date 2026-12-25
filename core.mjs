export const LIMITS = Object.freeze({
  sourceBytes: 8 * 1024 * 1024,
  dimension: 4096,
  pixels: 4 * 1024 * 1024,
  frames: 4096,
  selected: 256,
  fpsMin: 1,
  fpsMax: 30,
});

const PNG_BYTES = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let n = i;
  for (let b = 0; b < 8; b++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  CRC_TABLE[i] = n >>> 0;
}

export function crc32(bytes, from = 0, to = bytes.length) {
  let crc = 0xffffffff;
  for (let i = from; i < to; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bounded, static PNG envelope validation. Pixel/layout decoding is the browser's job. */
export function inspectPng(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected PNG bytes.');
  if (bytes.length > LIMITS.sourceBytes) throw new RangeError('PNG must be 8 MiB or smaller.');
  if (bytes.length < 45 || !PNG_BYTES.every((v, i) => bytes[i] === v)) {
    throw new Error('This is not a PNG file.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (offset) => view.getUint32(offset, false);
  let index = 8;
  let size;
  let seenPalette = false;
  let colorType;
  let seenIdat = false;
  let endedIdat = false;
  let dataBytes = 0;
  let chunks = 0;
  while (index + 12 <= bytes.length) {
    if (++chunks > 16384) throw new Error('This PNG has too many chunks.');
    const length = u32(index);
    const dataStart = index + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) throw new Error('PNG contains a truncated chunk.');
    const type = String.fromCharCode(...bytes.subarray(index + 4, dataStart));
    if (!/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(type)) throw new Error('PNG chunk type is invalid.');
    if (chunks === 1 && type !== 'IHDR') throw new Error('PNG is missing its header.');
    if (['acTL', 'fcTL', 'fdAT'].includes(type)) throw new Error('Animated PNG is not supported. Use a static sheet.');
    if (type !== 'IHDR' && type !== 'PLTE' && type !== 'IDAT' && type !== 'IEND' && /^[A-Z]/.test(type)) {
      throw new Error('PNG contains an unknown required chunk.');
    }
    if (type === 'IHDR') {
      if (chunks !== 1 || length !== 13) throw new Error('PNG header is malformed.');
      const width = u32(dataStart), height = u32(dataStart + 4);
      checkDimensions(width, height);
      const depth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      const depths = {0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16]};
      if (!depths[colorType]?.includes(depth) ||
          bytes[dataStart + 10] !== 0 || bytes[dataStart + 11] !== 0 || bytes[dataStart + 12] > 1) {
        throw new Error('Unsupported or invalid PNG header.');
      }
      size = {width, height};
    }
    if (type === 'PLTE') {
      if (seenPalette || seenIdat || [0, 4].includes(colorType) || length < 3 || length > 768 || length % 3) {
        throw new Error('PNG palette is malformed.');
      }
      seenPalette = true;
    }
    if (type === 'IDAT') {
      if (endedIdat || (colorType === 3 && !seenPalette)) throw new Error('PNG image data is malformed.');
      seenIdat = true;
      dataBytes += length;
    } else if (seenIdat) {
      endedIdat = true;
    }
    if (crc32(bytes, index + 4, dataEnd) !== u32(dataEnd)) throw new Error('PNG contains damaged data.');
    index = dataEnd + 4;
    if (type === 'IEND') {
      if (length || !dataBytes || index !== bytes.length) throw new Error('PNG end marker is invalid.');
      return size;
    }
  }
  throw new Error('PNG is incomplete.');
}

function assertInt(name, value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}.`);
  }
}

export function checkDimensions(width, height) {
  assertInt('Image width', width, 1, LIMITS.dimension);
  assertInt('Image height', height, 1, LIMITS.dimension);
  if (width * height > LIMITS.pixels) throw new RangeError('Image needs ≤ 4,194,304 pixels.');
}

export const STARTER_GRID = Object.freeze({width: 48, height: 48, offsetX: 4, offsetY: 4, gapX: 4, gapY: 4});

/** Full cells only, in row-major reading order. Pixel positions are top-left based. */
export function makeGrid(source, config) {
  const { width: sheetWidth, height: sheetHeight } = source;
  checkDimensions(sheetWidth, sheetHeight);
  const {width, height, offsetX, offsetY, gapX, gapY} = config;
  assertInt('Frame width', width, 1, LIMITS.dimension);
  assertInt('Frame height', height, 1, LIMITS.dimension);
  assertInt('Left offset', offsetX, 0, LIMITS.dimension - 1);
  assertInt('Top offset', offsetY, 0, LIMITS.dimension - 1);
  assertInt('Horizontal gap', gapX, 0, LIMITS.dimension - 1);
  assertInt('Vertical gap', gapY, 0, LIMITS.dimension - 1);
  const strideX = width + gapX, strideY = height + gapY;
  const columns = Math.max(0, Math.floor((sheetWidth - offsetX + gapX) / strideX));
  const rows = Math.max(0, Math.floor((sheetHeight - offsetY + gapY) / strideY));
  const count = columns * rows;
  if (!count) throw new RangeError('No complete frames fit. Check size and offsets.');
  if (count > LIMITS.frames) throw new RangeError('Grid is too dense. Increase the frame size or spacing (4,096 frames max).');
  return {width, height, offsetX, offsetY, gapX, gapY, strideX, strideY, columns, rows, count};
}

export function rectFor(grid, id) {
  if (!Number.isInteger(id) || id < 0 || id >= grid.count) return null;
  return {
    id,
    x: grid.offsetX + id % grid.columns * grid.strideX,
    y: grid.offsetY + Math.floor(id / grid.columns) * grid.strideY,
    width: grid.width,
    height: grid.height,
  };
}

export function frameAt(grid, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const dx = x - grid.offsetX, dy = y - grid.offsetY;
  if (dx < 0 || dy < 0) return null;
  const col = Math.floor(dx / grid.strideX), row = Math.floor(dy / grid.strideY);
  if (col >= grid.columns || row >= grid.rows || dx % grid.strideX >= grid.width || dy % grid.strideY >= grid.height) return null;
  return row * grid.columns + col;
}

export function suggestedGrid({width, height}) {
  const choose = size => [64, 48, 32, 24, 16].find(unit => size % unit === 0) ?? Math.min(size, 64);
  const grid = {width: choose(width), height: choose(height), offsetX: 0, offsetY: 0, gapX: 0, gapY: 0};
  try { makeGrid({width, height}, grid); return grid; }
  catch { return {...grid, width, height}; }
}

export function toggleFrame(ids, id, count) {
  assertInt('Frame index', id, 0, count - 1);
  if (ids.includes(id)) return ids.filter(n => n !== id);
  if (ids.length >= LIMITS.selected) throw new RangeError('Sequence can hold up to 256 frames.');
  return [...ids, id];
}

export function moveFrame(ids, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 ||
      from >= ids.length || to >= ids.length || from === to) return ids.slice();
  const next = ids.slice();
  const [picked] = next.splice(from, 1);
  next.splice(to, 0, picked);
  return next;
}

export function loopIndex(elapsed, fps, count, start = 0) {
  if (!count) return 0;
  const moved = Math.floor(Math.max(0, elapsed) * fps / 1000);
  return ((moved + start) % count + count) % count;
}

function exportFrames(grid, ids) {
  assertInt('Sequence length', ids.length, 1, LIMITS.selected);
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate frame IDs are not supported.');
  return ids.map(id => {
    const rect = rectFor(grid, id);
    if (!rect) throw new Error('Sequence contains an invalid frame.');
    return rect;
  });
}

/** Pack in a near-square layout, or fail before allocating an output canvas. */
export function contactLayout(grid, ids) {
  exportFrames(grid, ids);
  const total = ids.length;
  let best;
  for (let cols = 1; cols <= total; cols++) {
    const rows = Math.ceil(total / cols);
    const width = cols * grid.width, height = rows * grid.height;
    if (width > LIMITS.dimension || height > LIMITS.dimension || width * height > LIMITS.pixels) continue;
    const score = Math.abs(Math.log(width / height)) + (cols * rows - total) / total * 0.6;
    if (!best || score < best.score) best = {width, height, cols, rows, score};
  }
  if (!best) throw new RangeError('Contact sheet is too large. Deselect some frames.');
  const {width, height, cols, rows} = best;
  return {width, height, cols, rows};
}

export function coordinates(source, grid, ids, fps) {
  assertInt('FPS', fps, LIMITS.fpsMin, LIMITS.fpsMax);
  return {
    schema: 'spriteworkbench.frames.v1',
    image: {width: source.width, height: source.height},
    grid: {
      frameWidth: grid.width, frameHeight: grid.height,
      offsetX: grid.offsetX, offsetY: grid.offsetY,
      gapX: grid.gapX, gapY: grid.gapY,
    },
    animation: {fps, loop: true},
    frames: exportFrames(grid, ids),
  };
}
