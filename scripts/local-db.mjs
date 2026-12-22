// PC 안의 시험용 DB를 새로 만들고 샘플 데이터를 넣는다. 원격 DB는 건드리지 않는다.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { hashPassword } from './hash.mjs'
import { randomBytes } from 'node:crypto'

const PW = 'test1234!'
const run = (cmd) => execSync(`npx wrangler ${cmd}`, { stdio: 'inherit' })
rmSync('.wrangler/state/v3/d1', { recursive: true, force: true })
if (!existsSync('.dev.vars')) writeFileSync('.dev.vars', `ACCOUNT_KEY=${randomBytes(32).toString('base64')}\n`)
run('d1 migrations apply DB --local')
run('d1 execute DB --local --file=db/seed/sample_data.sql')
mkdirSync('.tmp', { recursive: true })
writeFileSync('.tmp/local-pw.sql', `UPDATE users SET password_hash = '${hashPassword(PW)}' WHERE password_hash = 'SAMPLE_NO_LOGIN';\n`)
run('d1 execute DB --local --file=.tmp/local-pw.sql')
console.log(`\n로컬 DB 준비 완료. admin@example.com / staff@example.com / user1@example.com, 비밀번호 ${PW}`)
