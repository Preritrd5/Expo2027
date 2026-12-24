export type PasswordStrengthLevel = 'Weak' | 'Fair' | 'Good' | 'Strong';

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: PasswordStrengthLevel;
  suggestion: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\-\s()]{7,25}$/;
const COMMON_PATTERNS = [
  '123456',
  '12345678',
  'password',
  'qwerty',
  'admin123',
  'welcome',
  'innovnexus',
  'letmein',
];

export function validateFullName(value: string): string | null {
  const clean = value.trim();
  if (!clean) return 'Enter your full name.';
  if (clean.length < 2) return 'Full name must be at least 2 characters.';
  if (clean.length > 120) return 'Full name must be 120 characters or fewer.';
  return null;
}

export function validateEmail(value: string): string | null {
  const clean = value.trim();
  if (!clean) return 'Enter your email address.';
  if (clean.length > 160 || !EMAIL_RE.test(clean)) return 'Enter a valid email address.';
  return null;
}

export function validatePassword(value: string, minLength: number, requireLetterAndDigit = false): string | null {
  if (!value) return 'Enter a password.';
  if (value.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  if (value.length > 128) return 'Password must be 128 characters or fewer.';
  if (requireLetterAndDigit && (!/[A-Za-z]/.test(value) || !/\d/.test(value))) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

export function validateOtpCode(value: string): string | null {
  const clean = value.trim();
  if (!clean) return 'Enter the 6-digit verification code.';
  if (!/^\d{6}$/.test(clean)) return 'Verification code must be 6 digits.';
  return null;
}

export function validateConfirmPassword(password: string, confirm: string): string | null {
  if (!confirm) return 'Confirm your password.';
  if (password !== confirm) return 'Passwords do not match.';
  return null;
}

export function validatePhone(value: string): string | null {
  const clean = value.trim();
  if (!clean) return null;
  if (clean.length > 40 || !PHONE_RE.test(clean)) {
    return 'Enter a valid phone number (7–25 digits or symbols).';
  }
  return null;
}

export function validateRoomNo(value: string): string | null {
  const clean = value.trim();
  if (!clean) return 'Enter or select your assigned room number.';
  if (clean.length > 40) return 'Room number must be 40 characters or fewer.';
  return null;
}

export function validatePasscode(value: string, required: boolean): string | null {
  if (!required) return null;
  if (!value.trim()) return 'Enter the required setup passcode.';
  if (value.length > 128) return 'Setup passcode is too long.';
  return null;
}

export function evaluatePasswordStrength(
  password: string,
  minLength = 6,
): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: 'Weak',
      suggestion: `Use at least ${minLength} characters with letters and numbers.`,
    };
  }

  const lower = password.toLowerCase();
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const varietyCount = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  const hasCommonPattern =
    COMMON_PATTERNS.some((p) => lower.includes(p)) || /^(.)\1{3,}$/.test(password);

  if (password.length < minLength || hasCommonPattern) {
    return {
      score: 1,
      label: 'Weak',
      suggestion: hasCommonPattern
        ? 'Avoid common or repeated patterns.'
        : `Add ${minLength - password.length} more character(s).`,
    };
  }

  let points = 1;
  if (password.length >= 8) points += 1;
  if (password.length >= 12) points += 1;
  if (varietyCount >= 2) points += 1;
  if (varietyCount >= 3) points += 1;

  if (points <= 2) {
    return {
      score: 2,
      label: 'Fair',
      suggestion: 'Mix uppercase, lowercase, numbers, or a symbol.',
    };
  }
  if (points === 3 || points === 4) {
    return {
      score: 3,
      label: 'Good',
      suggestion: hasSymbol ? 'Good length and character mix.' : 'Add a symbol or extra length for stronger security.',
    };
  }
  return {
    score: 4,
    label: 'Strong',
    suggestion: 'Strong password.',
  };
}
