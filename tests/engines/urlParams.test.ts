import { describe, expect, it } from 'vitest';
import { buildShareUnitUrl, parseLabUrlParams } from '../../src/utils/urlParams';

describe('urlParams (solo unit routing & share link builder)', () => {
  it('defaults to full teacher catalog mode at M01 when no query params are present', () => {
    const parsed = parseLabUrlParams('');
    expect(parsed).toEqual({
      isSoloMode: false,
      initialModuleId: 'M01',
      initialSubIndex: null,
      initialMode: 'explore',
    });
  });

  it('parses case-insensitive ?unit=m04&sub=2&mode=mission into solo mode', () => {
    const parsed = parseLabUrlParams('?unit=m04&sub=2&mode=mission');
    expect(parsed).toEqual({
      isSoloMode: true,
      initialModuleId: 'M04',
      initialSubIndex: 2,
      initialMode: 'mission',
    });
  });

  it('ignores invalid unit IDs and out-of-range sub indices safely', () => {
    const parsed = parseLabUrlParams('?unit=M99&sub=99');
    expect(parsed.isSoloMode).toBe(false);
    expect(parsed.initialModuleId).toBe('M01');
    expect(parsed.initialSubIndex).toBeNull();
  });

  it('builds clean shareable URLs without stale query params', () => {
    expect(
      buildShareUnitUrl({
        baseHref: 'http://localhost:4173/?unit=M01&foo=bar#top',
        moduleId: 'M10',
        subIndex: 4,
        mode: 'mission',
      }),
    ).toBe('http://localhost:4173/?unit=M10&sub=4&mode=mission');

    expect(
      buildShareUnitUrl({
        baseHref: 'https://example.github.io/vlab/',
        moduleId: 'M04',
      }),
    ).toBe('https://example.github.io/vlab/?unit=M04');
  });
});
