import { getSettings, one } from './db.ts'
import { addMinutes } from './time.ts'

/** 다시 연결된 뒤, 폰에 쌓여 있던 입금 알림이 먼저 처리되도록 자동취소를 미루는 시간(분) */
const RESUME_GRACE_MIN = 10
const LOW_BATTERY = 20
/** 배터리 알림을 다시 보낼 수 있게 되는 충전량. 20% 근처에서 알림이 반복되지 않게 한다 */
export const BATTERY_OK = 30

export const alertMin = (s: Record<string, string>) => Number(s.BANK_PUSH_ALERT_MIN ?? 30)
/** 마지막 신호 시각. 한 번도 연결되지 않은 기기는 등록 시각부터 센다 */
const BEAT = 'COALESCE(d.last_beat_at, d.created_at)'

/**
 * 자동취소를 멈출지. LIVE인데 사용 중인 기기가 모두 입금 알림을 못 받는 상태면 멈춘다.
 * 못 받는 상태: 신호가 끊김, 알림 받기가 꺼짐, 아직 한 번도 연결되지 않음, 연결·복구된 지 10분 이내.
 * 정상인 기기가 하나라도 있거나 등록된 기기가 없으면 멈추지 않는다.
 */
export async function holdCancel(db: D1Database, at: string): Promise<boolean> {
  const s = await getSettings(db)
  if (s.BANK_PUSH_MODE !== 'LIVE' || s.BANK_PUSH_HOLD_CANCEL !== 'Y') return false
  const r = await one<{ n: number; ok: number }>(db, `SELECT count(*) AS n,
      COALESCE(sum(d.last_beat_at >= ?1 AND COALESCE(d.listener_yn, 'Y') = 'Y' AND (d.resumed_at IS NULL OR d.resumed_at <= ?2)), 0) AS ok
    FROM bank_devices d WHERE d.status = 'ACTIVE'`, addMinutes(at, -alertMin(s)), addMinutes(at, -RESUME_GRACE_MIN))
  return r!.n > 0 && r!.ok === 0
}

/** 끊김·배터리 부족을 직원에게 알리는 문장. 같은 문제로는 한 번만 보내고, 정상으로 돌아오면 heartbeat가 표시를 지운다 */
export function deviceAlerts(db: D1Database, at: string, s: Record<string, string>): D1PreparedStatement[] {
  if ((s.BANK_PUSH_MODE ?? 'OFF') === 'OFF') return []
  const cut = addMinutes(at, -alertMin(s))
  const lost = `d.status = 'ACTIVE' AND d.alerted_at IS NULL AND (${BEAT} < ?2 OR d.listener_yn = 'N')`
  const low = `d.status = 'ACTIVE' AND d.battery_alerted_at IS NULL AND d.battery <= ${LOW_BATTERY} AND d.charging_yn = 'N'`
  const send = (type: string, title: string, body: string, cond: string) => db.prepare(`INSERT INTO notifications (user_id, noti_type, title, body, created_at)
    SELECT u.user_id, '${type}', '${title}', ${body}, ?1 FROM bank_devices d JOIN users u ON u.role IN ('STAFF','ADMIN') AND u.status = 'ACTIVE'
     WHERE ${cond} RETURNING noti_id, user_id, title, body`)
  return [
    send('DEVICE_LOST', '입금 알림 공기계를 확인해 주세요', `d.name || CASE WHEN ${BEAT} < ?2 THEN '의 연결이 끊겼습니다.' ELSE '의 알림 받기가 꺼져 있습니다.' END || ' 복구될 때까지 통장을 직접 확인해 주세요.'`, lost).bind(at, cut),
    db.prepare(`UPDATE bank_devices AS d SET alerted_at = ?1 WHERE ${lost}`).bind(at, cut),
    send('DEVICE_BATTERY', '입금 알림 공기계 배터리 부족', `d.name || ' 배터리가 ' || d.battery || '%입니다. 충전해 주세요.'`, low).bind(at),
    db.prepare(`UPDATE bank_devices AS d SET battery_alerted_at = ?1 WHERE ${low}`).bind(at),
  ]
}
