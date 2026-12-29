import { Hono } from 'hono'
import { ApiError, type AppEnv, type Ctx } from '../env.ts'
import { requireRole } from '../lib/auth.ts'
import { alertMin } from '../lib/bankdevice.ts'
import { newToken, sha256 } from '../lib/crypto.ts'
import { all, audit, getSettings, isUnique, one, runChecked } from '../lib/db.ts'
import { linkStmt, NO_DEPOSIT, type Deposit } from '../lib/deposits.ts'
import { filters, like, likeTel, paged } from '../lib/list.ts'
import { confirmStmts, findOrder, ORDER_SQL, refundStmts } from '../lib/orders.ts'
import { addMinutes, now } from '../lib/time.ts'
import { idParam, int, optText, readBody, text } from '../lib/validate.ts'

/** 입금내역(직원)과 공기계(최종관리자). admin.ts 안에 붙어 로그인·역할 검사를 함께 받는다 */
export const bankAdmin = new Hono<AppEnv>()
const owner = requireRole('ADMIN')
const uid = (c: Ctx) => c.get('user').user_id

// ── 입금내역 ─────────────────────────────────────────
const stateCond = filters({
  OPEN: `d.match_status IN ('SUGGEST','UNMATCHED')`,
  LINKED: `d.match_status IN ('AUTO','MANUAL')`,
  NEW: `d.match_status = 'NEW'`,
  IGNORED: `d.match_status = 'IGNORED'`,
})
// 원문에는 통장 잔액이 있을 수 있어 최종관리자에게만 보낸다
bankAdmin.get('/bank-deposits', async (c) => paged(c, `SELECT d.deposit_id, CASE WHEN ? = 'ADMIN' THEN d.raw_text END AS raw_text, d.raw_text IS NOT NULL AS has_raw, d.posted_at, d.direction, d.amount, d.depositor_name, d.match_status,
    d.order_id, d.suggest_order_id, d.note, d.handled_at, d.created_at, v.name AS device_name, h.name AS handler, u.name AS user_name, o.depositor_name AS order_depositor
  FROM bank_deposits d JOIN bank_devices v ON v.device_id = d.device_id
  LEFT JOIN orders o ON o.order_id = COALESCE(d.order_id, d.suggest_order_id) LEFT JOIN users u ON u.user_id = o.user_id
  LEFT JOIN users h ON h.user_id = d.handled_by
  WHERE ${stateCond(c.req.query('state'))} ORDER BY d.deposit_id DESC`, c.get('user').role))

async function theDeposit(c: Ctx): Promise<Deposit> {
  const d = await one<Deposit>(c.env.DB, 'SELECT * FROM bank_deposits WHERE deposit_id = ?', idParam(c))
  if (!d) throw new ApiError(404, '입금 내역을 찾을 수 없습니다.')
  return d
}

/** 연결할 주문 찾기. 검색어가 없으면 금액이 같은 주문과 추천 주문 */
bankAdmin.get('/bank-deposits/:id/candidates', async (c) => {
  const d = await theDeposit(c), q = (c.req.query('q') ?? '').trim()
  const cond = q ? `(u.name LIKE ?2 ESCAPE '\\' OR o.depositor_name LIKE ?2 ESCAPE '\\' OR u.phone LIKE ?4 ESCAPE '\\')` : '(o.amount = ?2 OR o.order_id = ?1)'
  return c.json({
    list: await all(c.env.DB, `${ORDER_SQL} WHERE ${cond} AND ${NO_DEPOSIT} AND o.created_at >= ?3 ORDER BY o.order_id = ?1 DESC, o.order_id DESC LIMIT 30`,
      d.suggest_order_id, q ? like(c) : d.amount, addMinutes(now(), -60 * 1440), ...(q ? [likeTel(c)] : [])),
  })
})

const OPEN = ['NEW', 'SUGGEST', 'UNMATCHED', 'IGNORED']

/**
 * 직원이 입금을 주문에 연결. 주문 상태에 따라 함께 처리한다.
 * 입금 대기·확인 중 → 확정 / 취소된 신청 → 환불 등록(refund_amount 필요) / 이미 확인된 주문 → 연결만
 */
bankAdmin.post('/bank-deposits/:id/link', async (c) => {
  const d = await theDeposit(c), b = await readBody(c), db = c.env.DB, by = uid(c)
  const o = await findOrder(db, int(b, 'order_id', '주문', 1))
  if (!o) throw new ApiError(404, '주문을 찾을 수 없습니다.')
  if (d.direction === 'OUT') throw new ApiError(409, '출금 알림은 연결할 수 없습니다.')
  // 읽지 못한 문구(금액 없음)도 직원이 원문을 보고 금액이 맞다고 확인해야 한다
  if (d.amount !== o.amount && b.amount_ok !== true) throw new ApiError(409, '입금액과 신청 금액이 다릅니다. 금액을 확인해 주세요.')
  const dead = o.res_status === 'CANCELLED' && (o.status === 'EXPIRED' || o.status === 'CANCELLED')
  if (dead && b.refund_amount === undefined) throw new ApiError(409, '취소된 신청입니다. 새로고침 후 환불 금액을 입력해 주세요.')
  const link = linkStmt(db, d.deposit_id, OPEN, 'MANUAL', o, optText(b, 'note', '메모', 200) ?? d.note, by)
  const log = audit(db, by, '입금연결', 'bank_deposits', d.deposit_id, `주문 ${o.order_id}, 입금 ${d.amount ?? '금액 모름'}, 신청 ${o.amount}원`)
  const next = o.status === 'PENDING' || o.status === 'CLAIMED' ? confirmStmts(db, o, by, true)
    : dead ? refundStmts(db, o, int(b, 'refund_amount', '환불 금액', 1, Math.max(o.amount, d.amount ?? 0)), by, true)
    // 입금 여부를 몰랐던 환불 대기 건은 이 입금으로 확인된 것이다
    : [db.prepare('UPDATE orders SET confirmed_by = ?, confirmed_at = ? WHERE order_id = ? AND confirmed_at IS NULL AND changes() > 0').bind(by, now(), o.order_id)]
  try {
    // 이력을 연결 바로 뒤에 두면 뒤 문장의 changes()가 1로 이어진다
    await runChecked(c, [link, log, ...next])
  } catch (e) {
    if (isUnique(e)) throw new ApiError(409, '이미 다른 입금과 연결된 주문입니다.')
    throw e
  }
  return c.json({ ok: true })
})

/** 예약과 상관없는 입금 */
bankAdmin.post('/bank-deposits/:id/ignore', async (c) => {
  const d = await theDeposit(c), db = c.env.DB, note = optText(await readBody(c), 'note', '메모', 200)
  await runChecked(c, [
    db.prepare(`UPDATE bank_deposits SET match_status = 'IGNORED', note = COALESCE(?, note), handled_by = ?, handled_at = ? WHERE deposit_id = ? AND match_status IN ('NEW','SUGGEST','UNMATCHED')`)
      .bind(note, uid(c), now(), d.deposit_id),
    audit(db, uid(c), '입금무시', 'bank_deposits', d.deposit_id, `${d.amount ?? '금액 모름'}${note ? `, ${note}` : ''}`),
  ])
  return c.json({ ok: true })
})

// ── 공기계 ───────────────────────────────────────────
bankAdmin.get('/bank-devices', owner, async (c) => {
  const db = c.env.DB, s = await getSettings(db)
  return c.json({
    mode: s.BANK_PUSH_MODE ?? 'OFF', alert_min: alertMin(s),
    list: await all(db, `SELECT d.device_id, d.name, d.token_tail, d.status, d.last_beat_at, d.last_event_at, d.battery, d.charging_yn, d.listener_yn, d.selftest_ok_at,
        d.queue_cnt, d.bank_noti_cnt, d.app_ver, d.created_at, d.revoked_at, d.device_fp IS NOT NULL AS pinned, COALESCE(d.last_beat_at, d.created_at) < ? AS lost
      FROM bank_devices d ORDER BY d.status, d.device_id DESC`, addMinutes(now(), -alertMin(s))),
  })
})

/** 토큰 원문은 이 응답에서 한 번만 보여 주고 DB에는 sha256만 저장한다 */
bankAdmin.post('/bank-devices', owner, async (c) => {
  const name = text(await readBody(c), 'name', '기기 이름', 30), token = newToken(), db = c.env.DB
  await runChecked(c, [
    db.prepare('INSERT INTO bank_devices (name, token_hash, token_tail, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(name, sha256(token), token.slice(-4), uid(c), now()),
    audit(db, uid(c), '공기계등록', 'bank_devices', name),
  ])
  return c.json({ token }, 201)
})

bankAdmin.post('/bank-devices/:id/revoke', owner, async (c) => {
  const id = idParam(c), db = c.env.DB
  await runChecked(c, [
    db.prepare(`UPDATE bank_devices SET status = 'REVOKED', revoked_by = ?, revoked_at = ? WHERE device_id = ? AND status = 'ACTIVE'`).bind(uid(c), now(), id),
    audit(db, uid(c), '공기계폐기', 'bank_devices', id),
  ])
  return c.json({ ok: true })
})
