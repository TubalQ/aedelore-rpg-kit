import crypto from "crypto";

/**
 * A new invite code: 8 characters of base32 (A-Z, 2-7), 40 bits (it was
 * 8 hex characters, 32 bits). Older hex codes keep working: joining compares
 * the stored code as typed, upper-cased.
 */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newShareCode(): string {
  const bytes = crypto.randomBytes(5);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}
