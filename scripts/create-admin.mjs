// 첫 최종관리자 계정용 SQL 파일 만들기. 비밀번호는 암호화된 값만 파일에 남는다.
//   npm run admin:sql  →  안내대로 입력  →  마지막에 나오는 명령 실행
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { hashPassword } from './hash.mjs'

const rl = createInterface({ input: process.stdin, output: process.stdout })
const email = (await rl.question('아이디(영문 소문자·숫자 4자 이상 또는 이메일): ')).trim().toLowerCase()
const name = (await rl.question('이름: ')).trim()
const phone = (await rl.question('휴대폰 번호(숫자만): ')).replace(/\D/g, '')
const pw = await rl.question('비밀번호(12자 이상, 화면에 보입니다): ')
rl.close()
const idOk = /^[a-z0-9][a-z0-9._-]{3,49}$/.test(email) || /^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)
// server/lib/validate.ts의 strongPassword와 같은 규칙
const v = pw.toLowerCase(), local = email.split('@')[0], head = local.length < 4 ? email : local
const easy = v.includes(head) || v.includes(phone) || new Set(v).size < 6 || /admin|passw|qwer|asdf|12345|abcd|1q2w|test1|관리자/.test(v)
if (!idOk || !name || !phone || pw.length < 12 || easy) { console.error('입력값을 확인해 주세요. 비밀번호에 아이디, 휴대폰 번호, 쉬운 단어는 넣을 수 없습니다.'); process.exit(1) }
mkdirSync('.tmp', { recursive: true })
writeFileSync('.tmp/admin.sql', `INSERT INTO users (email, password_hash, name, phone, role) VALUES ('${email}', '${hashPassword(pw)}', '${name.replaceAll("'", "''")}', '${phone}', 'ADMIN');\n`)
console.log('\n.tmp/admin.sql을 만들었습니다. 아래 명령을 실행한 뒤 파일을 지워 주세요.')
console.log('  시험: npx wrangler d1 execute DB --env test --remote --file=.tmp/admin.sql')
console.log('  운영: npx wrangler d1 execute DB --env production --remote --file=.tmp/admin.sql')
