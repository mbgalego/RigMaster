/**
 * Pure URL helper utilities for sprite asset loading (kept free of Phaser/DOM imports
 * so they can be shared cleanly between `SpriteRegistry` and Node unit tests).
 */

/**
 * Extracts a lowercase image file extension from a sprite URL, ignoring query parameters
 * and hash fragments, and falling back to `'webp'` when none is present.
 */
export function inferImageExtension(url: string): string {
  const clean = url.split(/[?#]/, 1)[0] ?? '';
  const lastSlash = clean.lastIndexOf('/');
  const filename = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  const lastDot = filename.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === filename.length - 1) return 'webp';
  const ext = filename.slice(lastDot + 1).toLowerCase();
  return /^[a-z0-9]+$/.test(ext) ? ext : 'webp';
}
