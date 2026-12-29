import { Hono } from 'hono'
import { ApiError, type AppEnv } from '../env.ts'
import { countTry, ipKey, limitTry } from '../lib/auth.ts'
import { sha256 } from '../lib/crypto.ts'
import { activePromo, all, getSettings, notiStaff, priceOf, runChecked } from '../lib/db.ts'
import { dayHours, dayPassOk, dayStart, findSpace, hourlyOpen, MAX_AHEAD_DAYS, openHours, seatDayStart, type Space } from '../lib/orders.ts'
import { addDays, hourAt, isDate, now, passEndDate, today } from '../lib/time.ts'
import { date, email, idParam, optText, phone, pick, readBody, text } from '../lib/validate.ts'

/** 로그인 없이 볼 수 있는 조회 */
export const pub = new Hono<AppEnv>()

const pickDate = (v: string | undefined) => (isDate(v) ? v : today())

pub.get('/home', async (c) => {
  const at = now()
  const [popups, promo, branches, settings] = await Promise.all([
    all(c.env.DB, `SELECT popup_id, title, content, image_path, link_url FROM popups
      WHERE use_yn = 'Y' AND start_at <= ?1 AND (end_at IS NULL OR end_at > ?1) ORDER BY sort_no, popup_id`, at),
    activePromo(c.env.DB, today()),
    all(c.env.DB, `SELECT branch_id, name, address FROM branches WHERE use_yn = 'Y' ORDER BY branch_id`), // 오시는 길
    getSettings(c.env.DB),
  ])
  return c.json({
    popups, promo, branches, max_ahead_days: MAX_AHEAD_DAYS,
    deposit_due_hours: Number(settings.DEPOSIT_DUE_HOURS), refund_limit_hours: Number(settings.REFUND_LIMIT_HOURS),
    contact_tel: settings.CONTACT_TEL ?? '', // 비어 있으면 화면에 표시하지 않는다
    naver_map_id: settings.NAVER_MAP_ID ?? '', // 네이버 지도 Client ID. 비어 있으면 지도 없이 주소와 버튼만 보여준다
  })
})

const roomView = (s: Space, promo: Awaited<ReturnType<typeof activePromo>>) => ({
  space_id: s.space_id, name: s.name, capacity: s.capacity, description: s.description, image_path: s.image_path,
  hour: priceOf(s.hourly_price!, promo), day: s.day_price === null ? null : priceOf(s.day_price, promo),
})

pub.get('/rooms', async (c) => {
  const db = c.env.DB, date = pickDate(c.req.query('date'))
  const [promo, settings] = await Promise.all([activePromo(db, today()), getSettings(db)])
  const rooms = await all<Space>(db, `SELECT s.* FROM spaces s JOIN branches b ON b.branch_id = s.branch_id
    WHERE s.space_type = 'ROOM' AND s.use_yn = 'Y' AND b.use_yn = 'Y' ORDER BY s.sort_no, s.space_id`)
  // free: 예약할 수 있는 시작 시각(0~23), day_start: 1일권이 시작되는 시각(그날 1일권을 살 수 없으면 null)
  const list = await Promise.all(rooms.map(async (r) => {
    const states = await dayHours(db, r.space_id, date)
    return { ...roomView(r, promo), free: states.flatMap((s, h) => (s === 'FREE' ? [h] : [])), day_start: dayStart(r, date, states, settings, hourlyOpen(c.env)) }
  }))
  return c.json({ date, promo, list })
})

pub.get('/rooms/:id', async (c) => {
  const db = c.env.DB, date = pickDate(c.req.query('date'))
  const s = await findSpace(db, idParam(c), 'ROOM')
  if (!s) throw new ApiError(404, '회의실을 찾을 수 없습니다.')
  const [states, promo, settings] = await Promise.all([dayHours(db, s.space_id, date), activePromo(db, today()), getSettings(db)])
  const { close } = openHours(settings), hourly = hourlyOpen(c.env)
  const hours = states.map((state, hour) => ({ hour, state, day_ok: dayPassOk(s, date, hour, close, hourly) }))
  return c.json({ date, promo, room: { ...roomView(s, promo), day_start: dayStart(s, date, states, settings, hourly) }, hours, refund_limit_hours: Number(settings.REFUND_LIMIT_HOURS) })
})

/** 요금표. 요금을 등록하지 않은 상품은 null */
pub.get('/prices', async (c) => {
  const db = c.env.DB
  const [promo, rooms, grades, products] = await Promise.all([
    activePromo(db, today()),
    all<Space>(db, `SELECT s.* FROM spaces s JOIN branches b ON b.branch_id = s.branch_id AND b.use_yn = 'Y' WHERE s.space_type = 'ROOM' AND s.use_yn = 'Y' ORDER BY s.sort_no, s.space_id`),
    all<{ grade_id: number; name: string; capacity: number }>(db, `SELECT g.grade_id, g.name, max(s.capacity) AS capacity FROM seat_grades g JOIN spaces s ON s.grade_id = g.grade_id AND s.use_yn = 'Y'
      JOIN branches b ON b.branch_id = s.branch_id AND b.use_yn = 'Y' GROUP BY g.grade_id ORDER BY g.sort_no, g.grade_id`),
    all<{ grade_id: number; unit: string; months: number; price: number }>(db, `SELECT grade_id, unit, months, price FROM pass_products WHERE use_yn = 'Y' ORDER BY months`),
  ])
  const of = (id: number, unit: string) => products.filter((p) => p.grade_id === id && p.unit === unit)
  return c.json({
    promo, terms: [...new Set(products.filter((p) => p.unit === 'MONTH').map((p) => p.months))],
    rooms: rooms.map((r) => ({ space_id: r.space_id, name: r.name, capacity: r.capacity, day: r.day_price === null ? null : priceOf(r.day_price, promo) })),
    grades: grades.map((g) => {
      const day = of(g.grade_id, 'DAY')[0]
      return { ...g, day: day ? priceOf(day.price, promo) : null, months: of(g.grade_id, 'MONTH').map((p) => ({ months: p.months, price: priceOf(p.price, promo) })) }
    }),
  })
})

/** 이용권 좌석. 하루(unit=DAY) 또는 월 단위로, 시작일과 개월수에 빈 좌석인지 함께 알려 준다 */
pub.get('/seats', async (c) => {
  const db = c.env.DB
  const start = pickDate(c.req.query('start'))
  const [sold, promo, settings] = await Promise.all([
    all<{ unit: string; months: number }>(db, `SELECT DISTINCT unit, months FROM pass_products WHERE use_yn = 'Y' ORDER BY unit, months`), activePromo(db, today()), getSettings(db),
  ])
  const terms = sold.filter((r) => r.unit === 'MONTH').map((r) => r.months), units = [...new Set(sold.map((r) => r.unit))]
  const unit = c.req.query('unit') === 'DAY' ? 'DAY' : 'MONTH', asked = Number(c.req.query('months'))
  const months = unit === 'DAY' ? 1 : terms.includes(asked) ? asked : (terms[0] ?? 1)
  const end = unit === 'DAY' ? start : passEndDate(start, months)
  const rows = await all<{ price: number }>(db, `
    SELECT s.space_id, s.name, s.capacity, s.description, s.image_path, g.grade_id, g.name AS grade_name, p.product_id, p.name AS product_name, p.price,
           (EXISTS (SELECT 1 FROM pass_locks l WHERE l.space_id = s.space_id AND l.use_date BETWEEN ?2 AND ?3)
            OR EXISTS (SELECT 1 FROM space_closures x WHERE x.space_id = s.space_id AND x.start_at < ?4 AND x.end_at > ?5)) AS taken
      FROM spaces s JOIN branches b ON b.branch_id = s.branch_id AND b.use_yn = 'Y'
      JOIN seat_grades g ON g.grade_id = s.grade_id
      JOIN pass_products p ON p.grade_id = s.grade_id AND p.use_yn = 'Y' AND p.unit = ?6 AND p.months = ?1
     WHERE s.space_type = 'SEAT' AND s.use_yn = 'Y' ORDER BY g.sort_no, s.sort_no, s.space_id`,
    months, start, end, hourAt(end, 24), hourAt(start, 0), unit)
  return c.json({
    // day_start: 하루 이용권이 시작되는 시각. 오늘 운영이 끝났으면 null
    start, end, unit, units, months, terms, day_start: seatDayStart(start, settings), promo, max_start: addDays(today(), MAX_AHEAD_DAYS),
    list: rows.map(({ price, ...r }) => ({ ...r, price: priceOf(price, promo) })),
  })
})

const INQUIRY = { BOOKING: '예약상담', FRANCHISE: '가맹문의', ETC: '기타문의' }
/**
 * 문의 접수. 로그인이 필요 없어 접속 위치마다 15분에 5건까지 받는다. 알림에는 문의한 사람의 정보를 넣지 않는다.
 * 여러 위치에서 잇달아 보내도 알림이 쌓이지 않게, 처리 전 문의가 이어지면 10분(정각부터 나눈 구간)에 한 번만 알린다
 */
pub.post('/inquiries', async (c) => {
  const db = c.env.DB, at = now(), ip = ipKey(c.req.header('cf-connecting-ip'))
  await limitTry(c, `inquiry:${ip}`)
  const b = await readBody(c)
  const kind = pick(b, 'kind', '문의 종류', ['BOOKING', 'FRANCHISE', 'ETC'] as const)
  // 예약상담은 희망일이, 나머지는 이메일이 꼭 있어야 한다
  const call = kind === 'BOOKING', hope = call ? date(b, 'hope_date', '희망') : null
  if (hope && hope < today()) throw new ApiError(400, '희망 날짜는 오늘부터 선택해 주세요.')
  const v = [text(b, 'name', '이름', 50), phone(b), call && !b.email ? null : email(b), hope, optText(b, 'region', '희망 지역', 100), optText(b, 'title', '제목', 100), optText(b, 'content', '문의 내용', 2000)]
  if (b.agree !== true) throw new ApiError(400, '개인정보 수집·이용에 동의해 주세요.')
  await countTry(db, sha256(`inquiry:${ip}`), 5, '문의 접수가')
  await runChecked(c, [
    db.prepare('INSERT INTO inquiries (kind, name, phone, email, hope_date, region, title, content, agreed_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)').bind(kind, ...v, at),
    notiStaff(db, 'INQUIRY', '새 문의가 들어왔습니다', `${INQUIRY[kind]}가 접수되었습니다. 문의 관리에서 확인해 주세요.`,
      `(SELECT count(*) FROM inquiries WHERE status = 'NEW' AND created_at >= ?) = 1`, `${at.slice(0, 15)}0:00`),
  ])
  return c.json({ ok: true }, 201)
})

/** 업로드된 사진. 파일 이름이 매번 새로 만들어지므로 오래 캐시해도 된다 */
export const files = new Hono<AppEnv>()
files.get('/:kind/:name', async (c) => {
  const obj = await c.env.FILES.get(`${c.req.param('kind')}/${c.req.param('name')}`)
  if (!obj) throw new ApiError(404, '파일을 찾을 수 없습니다.')
  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff',
    },
  })
})
