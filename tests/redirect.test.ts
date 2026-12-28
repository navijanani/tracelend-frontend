import { safeRedirect } from '../src/lib/redirect';

describe('safeRedirect', () => {
  it('keeps paths on this site', () => {
    expect(safeRedirect('/p/123/traces?status=error')).toBe('/p/123/traces?status=error');
    expect(safeRedirect('/')).toBe('/');
  });

  it.each([
    'https://evil.example/',
    '//evil.example/path',
    '/\\evil.example',
    'javascript:alert(1)',
    'evil.example',
    '/ok\nSet-Cookie: x=1',
    '',
  ])('sends %j home', (target) => {
    expect(safeRedirect(target)).toBe('/');
  });

  it('handles missing values', () => {
    expect(safeRedirect(null)).toBe('/');
    expect(safeRedirect(undefined, '/projects')).toBe('/projects');
  });
});
