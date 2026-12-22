// server/lib/crypto.ts의 hashPassword와 같은 형식 (둘 중 하나를 바꾸면 함께 바꿀 것)
import { randomBytes, scryptSync } from 'node:crypto'
export function hashPassword(pw) {
  const salt = randomBytes(16)
  const key = scryptSync(pw.normalize('NFC'), salt, 32, { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 })
  return ['scrypt', 16384, 8, 5, salt.toString('base64'), key.toString('base64')].join('$')
}
