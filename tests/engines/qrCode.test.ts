import { describe, expect, it } from 'vitest';
import { generateQrMatrix } from '../../src/utils/qrCode';

describe('qrCode (ISO/IEC 18004 offline encoder)', () => {
  it('encodes short solo-unit URL into a valid QR matrix with finder patterns', () => {
    const qr = generateQrMatrix('http://localhost:4173/?unit=M04');
    expect(qr.version).toBeGreaterThanOrEqual(2);
    expect(qr.size).toBe(qr.version * 4 + 17);
    expect(qr.modules.length).toBe(qr.size);
    expect(qr.modules[0].length).toBe(qr.size);

    // Top-left 7x7 finder outer border must be dark, center 3x3 must be dark
    for (let i = 0; i < 7; i += 1) {
      expect(qr.modules[0][i]).toBe(true);
      expect(qr.modules[6][i]).toBe(true);
      expect(qr.modules[i][0]).toBe(true);
      expect(qr.modules[i][6]).toBe(true);
    }
    expect(qr.modules[3][3]).toBe(true);
    expect(qr.modules[1][1]).toBe(false);

    // Top-right and bottom-left finder centers must be dark
    expect(qr.modules[3][qr.size - 4]).toBe(true);
    expect(qr.modules[qr.size - 4][3]).toBe(true);
  });

  it('produces deterministic output and supports long GitHub Pages URLs', () => {
    const longUrl =
      'https://science-teacher.github.io/junior-science-virtual-lab/index.html?unit=M13&sub=3&mode=mission';
    const first = generateQrMatrix(longUrl);
    const second = generateQrMatrix(longUrl);
    expect(first).toEqual(second);
    expect(first.version).toBeLessThanOrEqual(10);
  });
});

it('places both copies of format information in scan order for a decoded lesson URL', () => {
  // Reference matrix independently read with ZXing-C++.
  const { modules } = generateQrMatrix('http://localhost:4189/?unit=M20&sub=4');
  expect(modules.map(row => Number(row[8])).join('')).toBe('00111111010100101000110111101');
  expect(modules[8].map(Number).join('')).toBe('10111110001100110101101111100');
});
