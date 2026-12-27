export const USERNAME_PATTERN = /^[\p{L}\p{N}_-]{2,32}$/u;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeUsername(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username) && !username.includes("@");
}

export function usernameKey(username: string): string {
  return normalizeUsername(username).toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim()) && email.trim().length <= 254;
}

export function isEmailIdentifier(identifier: string): boolean {
  return identifier.includes("@");
}

export const USERNAME_RULE_HINT = "2–32 位中文、字母、数字、_ 或 -";
