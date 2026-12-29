import { Hono } from 'hono'
import { ApiError, type AppEnv } from '../env.ts'
import { activePromo, all, getSettings, priceOf } from '../lib/db.ts'
import { dayHours, dayPassOk, findSpace, MAX_AHEAD_DAYS, openHours, type Space } from '../lib/orders.ts'
import { addDays, hourAt, isDate, now, passEndDate, today } from '../lib/time.ts'
import { idParam } from '../lib/validate.ts'

/** 로그인 없이 볼 수 있는 조회 */
export const pub = new Hono<AppEnv>()

const pickDate = (v: string | undefined) => (isDate(v) ? v : today())

pub.get('/home', async (c) => {
  const at = now()
  const [popups, promo] = await Promise.all([
    all(c.env.DB, `SELECT popup_id, title, content, image_path, link_url FROM popups
      WHERE use_yn = 'Y' AND start_at <= ?1 AND (end_at IS NULL OR end_at > ?1) ORDER BY sort_no, popup_id`, at),
    activePromo(c.env.DB, today()),
  ])
  return c.json({ popups, promo, max_ahead_days: MAX_AHEAD_DAYS })
})

const roomView = (s: Space, promo: Awaited<ReturnType<typeof activePromo>>) => ({
  space_id: s.space_id, name: s.name, capacity: s.capacity, description: s.description, image_path: s.image_path,
  hour: priceOf(s.hourly_price!, promo), day: s.day_price === null ? null : priceOf(s.day_price, promo),
})

pub.get('/rooms', async (c) => {
  const db = c.env.DB, date = pickDate(c.req.query('date'))
  const promo = await activePromo(db, today())
  const rooms = await all<Space>(db, `SELECT s.* FROM spaces s JOIN branches b ON b.branch_id = s.branch_id
    WHERE s.space_type = 'ROOM' AND s.use_yn = 'Y' AND b.use_yn = 'Y' ORDER BY s.sort_no, s.space_id`)
  // free: 예약할 수 있는 시작 시각(0~23)
  const list = await Promise.all(rooms.map(async (r) => ({
    ...roomView(r, promo), free: (await dayHours(db, r.space_id, date)).flatMap((s, h) => (s === 'FREE' ? [h] : [])),
  })))
  return c.json({ date, promo, list })
})

pub.get('/rooms/:id', async (c) => {
  const db = c.env.DB, date = pickDate(c.req.query('date'))
  const s = await findSpace(db, idParam(c), 'ROOM')
  if (!s) throw new ApiError(404, '회의실을 찾을 수 없습니다.')
  const [states, promo, settings] = await Promise.all([dayHours(db, s.space_id, date), activePromo(db, today()), getSettings(db)])
  const { close } = openHours(settings)
  const hours = states.map((state, hour) => ({ hour, state, day_ok: dayPassOk(s, hour, close) }))
  return c.json({ date, promo, room: roomView(s, promo), hours, refund_limit_hours: Number(settings.REFUND_LIMIT_HOURS) })
})

/** 월 이용권 좌석. 시작일과 개월수로 빈 좌석인지 함께 알려 준다 */
pub.get('/seats', async (c) => {
  const db = c.env.DB
  const start = pickDate(c.req.query('start'))
  const terms = (await all<{ months: number }>(db, `SELECT DISTINCT months FROM pass_products WHERE use_yn = 'Y' ORDER BY months`)).map((r) => r.months)
  const asked = Number(c.req.query('months'))
  const months = terms.includes(asked) ? asked : (terms[0] ?? 1)
  const end = passEndDate(start, months)
  const promo = await activePromo(db, today())
  const rows = await all<{ price: number }>(db, `
    SELECT s.space_id, s.name, s.capacity, s.description, s.image_path, g.grade_id, g.name AS grade_name, p.product_id, p.name AS product_name, p.price,
           (EXISTS (SELECT 1 FROM pass_locks l WHERE l.space_id = s.space_id AND l.use_date BETWEEN ?2 AND ?3)
            OR EXISTS (SELECT 1 FROM space_closures x WHERE x.space_id = s.space_id AND x.start_at < ?4 AND x.end_at > ?5)) AS taken
      FROM spaces s JOIN branches b ON b.branch_id = s.branch_id AND b.use_yn = 'Y'
      JOIN seat_grades g ON g.grade_id = s.grade_id
      JOIN pass_products p ON p.grade_id = s.grade_id AND p.use_yn = 'Y' AND p.months = ?1
     WHERE s.space_type = 'SEAT' AND s.use_yn = 'Y' ORDER BY g.sort_no, s.sort_no, s.space_id`,
    months, start, end, hourAt(end, 24), hourAt(start, 0))
  return c.json({
    start, end, months, terms, promo, max_start: addDays(today(), MAX_AHEAD_DAYS),
    list: rows.map(({ price, ...r }) => ({ ...r, price: priceOf(price, promo) })),
  })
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
