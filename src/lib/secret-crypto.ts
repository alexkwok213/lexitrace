import crypto from "node:crypto";

const ENC_PREFIX = "enc:v1:";

function resolveEncryptionKey(): Buffer | null {
  const raw = (
    process.env.LEXITRACE_SECRETS_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!raw) return null;
  return crypto.createHash("sha256").update(`lexitrace:secrets:v1:${raw}`).digest();
}

/**
 * Encrypts sensitive user credentials (e.g. AI API keys) at rest using AES-256-GCM
 * when a server-side secret is configured. Falls back to passthrough in local dev
 * without server keys, and preserves idempotency if already encrypted.
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) return "";
  if (plaintext.startsWith(ENC_PREFIX)) return plaintext;
  const key = resolveEncryptionKey();
  if (!key) return plaintext;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM encrypted secrets; transparently returns legacy plaintext
 * values that do not carry the `enc:v1:` prefix for zero-downtime migration.
 */
export function decryptSecret(stored: string): string {
  if (!stored) return "";
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  const key = resolveEncryptionKey();
  if (!key) return "";

  const parts = stored.slice(ENC_PREFIX.length).split(":");
  if (parts.length !== 3) return "";
  try {
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const ciphertext = Buffer.from(parts[2], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
