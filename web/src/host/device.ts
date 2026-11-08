/** Phones/tablets where on-screen controls belong (excludes Windows touch PCs). */
export function isPhoneOrTablet(): boolean {
  const ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) return false;
  if (/Android/i.test(ua)) return true;
  if (/iPhone|iPod|iPad/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  return false;
}
