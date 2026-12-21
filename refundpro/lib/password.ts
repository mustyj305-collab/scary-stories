export function validatePassword(p: string): string | null {
  if (p.length < 12) return 'Password must be at least 12 characters.';
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/\d/.test(p) || !/[^A-Za-z0-9]/.test(p)) {
    return 'Use upper and lower case letters, a number and a symbol.';
  }
  return null;
}
