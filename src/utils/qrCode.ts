/**
 * 純 TypeScript 零外部相依 ISO/IEC 18004 QR Code 編碼器（Byte 模式、容錯等級 M、版本 1–10）
 * 專為課堂離線投影與學生平板掃描設計，不呼叫任何外部 API。
 */

export interface QrMatrixResult {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpec {
  version: number;
  totalCodewords: number;
  ecCodewordsPerBlock: number;
  numBlocksGroup1: number;
  dataCodewordsGroup1: number;
  numBlocksGroup2: number;
  dataCodewordsGroup2: number;
  alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 9 — Error Correction Level M (15% recovery), Versions 1–10 (up to 213 bytes)
const VERSION_SPECS_M: readonly VersionSpec[] = [
  {
    version: 1,
    totalCodewords: 26,
    ecCodewordsPerBlock: 10,
    numBlocksGroup1: 1,
    dataCodewordsGroup1: 16,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [],
  },
  {
    version: 2,
    totalCodewords: 44,
    ecCodewordsPerBlock: 16,
    numBlocksGroup1: 1,
    dataCodewordsGroup1: 28,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 18],
  },
  {
    version: 3,
    totalCodewords: 70,
    ecCodewordsPerBlock: 26,
    numBlocksGroup1: 1,
    dataCodewordsGroup1: 44,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 22],
  },
  {
    version: 4,
    totalCodewords: 100,
    ecCodewordsPerBlock: 18,
    numBlocksGroup1: 2,
    dataCodewordsGroup1: 32,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 26],
  },
  {
    version: 5,
    totalCodewords: 134,
    ecCodewordsPerBlock: 24,
    numBlocksGroup1: 2,
    dataCodewordsGroup1: 43,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 30],
  },
  {
    version: 6,
    totalCodewords: 172,
    ecCodewordsPerBlock: 16,
    numBlocksGroup1: 4,
    dataCodewordsGroup1: 27,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 34],
  },
  {
    version: 7,
    totalCodewords: 196,
    ecCodewordsPerBlock: 18,
    numBlocksGroup1: 4,
    dataCodewordsGroup1: 31,
    numBlocksGroup2: 0,
    dataCodewordsGroup2: 0,
    alignmentCenters: [6, 22, 38],
  },
  {
    version: 8,
    totalCodewords: 242,
    ecCodewordsPerBlock: 22,
    numBlocksGroup1: 2,
    dataCodewordsGroup1: 38,
    numBlocksGroup2: 2,
    dataCodewordsGroup2: 39,
    alignmentCenters: [6, 24, 42],
  },
  {
    version: 9,
    totalCodewords: 292,
    ecCodewordsPerBlock: 22,
    numBlocksGroup1: 3,
    dataCodewordsGroup1: 36,
    numBlocksGroup2: 2,
    dataCodewordsGroup2: 37,
    alignmentCenters: [6, 26, 46],
  },
  {
    version: 10,
    totalCodewords: 346,
    ecCodewordsPerBlock: 26,
    numBlocksGroup1: 4,
    dataCodewordsGroup1: 43,
    numBlocksGroup2: 1,
    dataCodewordsGroup2: 44,
    alignmentCenters: [6, 28, 50],
  },
];

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildReedSolomonGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeReedSolomonRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const generator = buildReedSolomonGenerator(ecCount);
  const remainder = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ remainder[0];
    for (let j = 0; j < ecCount - 1; j += 1) {
      remainder[j] = remainder[j + 1] ^ gfMul(generator[j + 1], factor);
    }
    remainder[ecCount - 1] = gfMul(generator[ecCount], factor);
  }
  return remainder;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function selectVersionSpec(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const totalDataCodewords =
      spec.numBlocksGroup1 * spec.dataCodewordsGroup1 +
      spec.numBlocksGroup2 * spec.dataCodewordsGroup2;
    const countBits = spec.version <= 9 ? 8 : 16;
    const requiredBits = 4 + countBits + byteLength * 8;
    if (requiredBits <= totalDataCodewords * 8) {
      return spec;
    }
  }
  throw new Error('URL 長度超過離線 QR Code 版本 10 容量上限');
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataCodewords =
    spec.numBlocksGroup1 * spec.dataCodewordsGroup1 +
    spec.numBlocksGroup2 * spec.dataCodewordsGroup2;
  const totalDataBits = totalDataCodewords * 8;

  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) {
      bits.push((value >>> i) & 1);
    }
  };

  // Byte mode indicator: 0100
  pushBits(0b0100, 4);
  // Character count indicator
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  // Payload bytes
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) {
    bits.push(0);
  }
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCodewords = new Uint8Array(totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k += 1) {
      b = (b << 1) | bits[i + k];
    }
    dataCodewords[byteIdx] = b;
    byteIdx += 1;
  }

  // Pad codewords alternating 0xEC, 0x11
  let toggle = true;
  while (byteIdx < totalDataCodewords) {
    dataCodewords[byteIdx] = toggle ? 0xec : 0x11;
    toggle = !toggle;
    byteIdx += 1;
  }

  // Split into RS blocks & interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.numBlocksGroup1; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.dataCodewordsGroup1);
    offset += spec.dataCodewordsGroup1;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }
  for (let i = 0; i < spec.numBlocksGroup2; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.dataCodewordsGroup2);
    offset += spec.dataCodewordsGroup2;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }

  const interleaved = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  const maxDataLen = Math.max(spec.dataCodewordsGroup1, spec.dataCodewordsGroup2);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        interleaved[outIdx] = block[i];
        outIdx += 1;
      }
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const block of ecBlocks) {
      interleaved[outIdx] = block[i];
      outIdx += 1;
    }
  }

  return interleaved;
}

function createEmptyGrid(size: number): {
  modules: boolean[][];
  isFunction: boolean[][];
} {
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunction = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  return { modules, isFunction };
}

function setFunctionModule(
  modules: boolean[][],
  isFunction: boolean[][],
  row: number,
  col: number,
  isDark: boolean,
) {
  modules[row][col] = isDark;
  isFunction[row][col] = true;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
) {
  const size = modules.length;
  for (let dr = -4; dr <= 4; dr += 1) {
    for (let dc = -4; dc <= 4; dc += 1) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      const isDark = dist !== 2 && dist !== 4;
      setFunctionModule(modules, isFunction, r, c, isDark);
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(modules, isFunction, centerRow + dr, centerCol + dc, dist !== 1);
    }
  }
}

function drawFormatBits(
  modules: boolean[][],
  isFunction: boolean[][],
  maskPattern: number,
) {
  // ECC Level M = 00 (2 bits), followed by 3-bit maskPattern
  const data = (0b00 << 3) | (maskPattern & 0b111);
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const size = modules.length;

  for (let i = 0; i <= 5; i += 1) {
    setFunctionModule(modules, isFunction, i, 8, ((bits >>> i) & 1) !== 0);
  }
  setFunctionModule(modules, isFunction, 7, 8, ((bits >>> 6) & 1) !== 0);
  setFunctionModule(modules, isFunction, 8, 8, ((bits >>> 7) & 1) !== 0);
  setFunctionModule(modules, isFunction, 8, 7, ((bits >>> 8) & 1) !== 0);
  for (let i = 9; i < 15; i += 1) {
    setFunctionModule(modules, isFunction, 8, 14 - i, ((bits >>> i) & 1) !== 0);
  }

  for (let i = 0; i < 8; i += 1) {
    setFunctionModule(modules, isFunction, 8, size - 1 - i, ((bits >>> i) & 1) !== 0);
  }
  for (let i = 8; i < 15; i += 1) {
    setFunctionModule(modules, isFunction, size - 15 + i, 8, ((bits >>> i) & 1) !== 0);
  }
  // Dark module
  setFunctionModule(modules, isFunction, size - 8, 8, true);
}

function drawVersionBits(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number,
) {
  if (version < 7) return;
  let rem = version;
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25);
  }
  const bits = (version << 12) | rem;
  const size = modules.length;
  for (let i = 0; i < 18; i += 1) {
    const bit = ((bits >>> i) & 1) !== 0;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(modules, isFunction, a, b, bit);
    setFunctionModule(modules, isFunction, b, a, bit);
  }
}

function drawFunctionPatterns(
  modules: boolean[][],
  isFunction: boolean[][],
  spec: VersionSpec,
) {
  const size = modules.length;

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    setFunctionModule(modules, isFunction, 6, i, i % 2 === 0);
    setFunctionModule(modules, isFunction, i, 6, i % 2 === 0);
  }

  // Finder patterns
  drawFinderPattern(modules, isFunction, 3, 3);
  drawFinderPattern(modules, isFunction, 3, size - 4);
  drawFinderPattern(modules, isFunction, size - 4, 3);

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isFinderCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (!isFinderCorner) {
        drawAlignmentPattern(modules, isFunction, centers[i], centers[j]);
      }
    }
  }

  // Reserve format & version info areas
  drawFormatBits(modules, isFunction, 0);
  drawVersionBits(modules, isFunction, spec.version);
}

function drawDataCodewords(
  modules: boolean[][],
  isFunction: boolean[][],
  codewords: Uint8Array,
) {
  const size = modules.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) {
      right = 5;
    }
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const row = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const col = right - j;
        if (isFunction[row][col]) continue;
        let isDark = false;
        if (bitIndex < totalBits) {
          const byteVal = codewords[bitIndex >>> 3];
          isDark = ((byteVal >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex += 1;
        }
        modules[row][col] = isDark;
      }
    }
  }
}

function shouldInvertForMask(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(
  modules: boolean[][],
  isFunction: boolean[][],
  mask: number,
) {
  const size = modules.length;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && shouldInvertForMask(mask, r, c)) {
        modules[r][c] = !modules[r][c];
      }
    }
  }
}

function computePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: 5+ same-colored adjacent modules in rows and columns
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 same-colored blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const color = modules[r][c];
      if (
        color === modules[r][c + 1] &&
        color === modules[r + 1][c] &&
        color === modules[r + 1][c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 4: balance of dark vs light modules
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * 將任意字串（如單一單元直連網址）編碼為標準 QR Code 布林矩陣
 */
export function generateQrMatrix(text: string): QrMatrixResult {
  const bytes = encodeUtf8(text);
  const spec = selectVersionSpec(bytes.length);
  const size = spec.version * 4 + 17;
  const codewords = buildCodewords(bytes, spec);

  const { modules, isFunction } = createEmptyGrid(size);
  drawFunctionPatterns(modules, isFunction, spec);
  drawDataCodewords(modules, isFunction, codewords);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    applyMask(modules, isFunction, mask);
    drawFormatBits(modules, isFunction, mask);
    const score = computePenaltyScore(modules);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = mask;
    }
    // Revert mask
    applyMask(modules, isFunction, mask);
  }

  applyMask(modules, isFunction, bestMask);
  drawFormatBits(modules, isFunction, bestMask);

  return {
    version: spec.version,
    size,
    modules,
  };
}
