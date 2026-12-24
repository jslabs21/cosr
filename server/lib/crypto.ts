import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { ApiError } from '../env.ts'

// 비밀번호: scrypt (OWASP 권장값 N=2^14, r=8, p=5). 저장 형식 scrypt$N$r$p$salt$hash
const N = 16384, R = 8, P = 5

function derive(pw: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((ok, fail) =>
    scrypt(pw.normalize('NFC'), salt, 32, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k as Buffer))))
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(pw, salt, N, R, P)
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$')
}

/** 계정이 없을 때도 같은 시간이 걸리도록 비교할 가짜 값 */
export const DUMMY_HASH = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !hash) return false
  const key = await derive(pw, Buffer.from(salt, 'base64'), +n, +r, +p)
  const want = Buffer.from(hash, 'base64')
  return key.length === want.length && timingSafeEqual(key, want)
}

export const newToken = () => randomBytes(32).toString('base64url')
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

/** 헷갈리는 글자(0,O,1,l,I)를 뺀 임시 비밀번호 */
export function tempPassword(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let out = ''
  while (out.length < 12) for (const b of randomBytes(16)) if (b < 216 && out.length < 12) out += chars[b % 54]
  return out
}

// 환불계좌: AES-256-GCM. 저장 형식 v1.<iv>.<암호문>
async function accountKey(secret?: string): Promise<CryptoKey> {
  const raw = Buffer.from(secret ?? '', 'base64')
  if (raw.length !== 32) throw new ApiError(500, '환불계좌 암호화 키가 설정되지 않았습니다. 관리자에게 문의해 주세요.')
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function encryptAccount(plain: string, secret?: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const out = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await accountKey(secret), new TextEncoder().encode(plain))
  return `v1.${Buffer.from(iv).toString('base64url')}.${Buffer.from(out).toString('base64url')}`
}

export async function decryptAccount(enc: string, secret?: string): Promise<string> {
  const [, iv, data] = enc.split('.')
  const out = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Buffer.from(iv, 'base64url') }, await accountKey(secret), Buffer.from(data, 'base64url'))
  return new TextDecoder().decode(out)
}

/** 이력·알림용 계좌 표시: 은행과 뒤 4자리만 */
export const maskAccount = (bank: string | null, no: string) => `${bank ?? ''} ****${no.slice(-4)}`
/** 저장된 환불계좌를 가려서 표시. 바꾸기 전 계좌를 이력에 남길 때 쓴다 */
export const maskSaved = async (r: { bank_name: string | null; account_enc: string | null }, secret?: string) =>
  r.account_enc ? decryptAccount(r.account_enc, secret).then((no) => maskAccount(r.bank_name, no), () => `${r.bank_name} (읽을 수 없음)`) : '없음'
