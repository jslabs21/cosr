import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { ApiError, type AppEnv, type Env } from './env.ts'
import { matchPending } from './lib/deposits.ts'
import { scheduled } from './lib/orders.ts'
import { admin } from './routes/admin.ts'
import { auth } from './routes/auth.ts'
import { bankpush } from './routes/bankpush.ts'
import { customer } from './routes/customer.ts'
import { files, pub } from './routes/public.ts'

export const app = new Hono<AppEnv>()

// Android 앱(Capacitor)의 화면 주소. iOS를 만들 때 'capacitor://localhost' 추가
const APP_ORIGINS = ['https://localhost' /* , 'capacitor://localhost' */]
app.use('/api/*', cors({ origin: APP_ORIGINS, allowHeaders: ['authorization', 'content-type', 'x-client'], maxAge: 86400 }))

app.use('/api/*', async (c, next) => {
  c.header('cache-control', 'no-store')
  // 다른 사이트에서 몰래 보낸 요청(CSRF)은 이 헤더를 붙일 수 없다
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && !c.req.header('x-client')) throw new ApiError(403, '허용되지 않은 요청입니다.')
  await next()
})
app.use('/api/*', bodyLimit({ maxSize: 6 * 1024 * 1024, onError: () => { throw new ApiError(413, '파일이 너무 큽니다.') } }))

app.route('/api', auth)
app.route('/api', pub)
app.route('/api/admin', admin)
app.route('/api/my', customer)
app.route('/files', files)
app.route('/dpush', bankpush) // 공기계 앱 전용. 쿠키를 쓰지 않아 x-client 검사가 필요 없다

app.notFound((c) => c.json({ message: '없는 주소입니다.' }, 404))
app.onError((e, c) => {
  if (e instanceof ApiError) return c.json({ message: e.message }, e.status)
  console.error(c.req.method, c.req.path, e)
  return c.json({ message: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' }, 500)
})

export default {
  fetch: app.fetch,
  scheduled: async (_event, env, ctx) => {
    const wait = (p: Promise<unknown>) => ctx.waitUntil(p)
    // 받아 둔 입금을 먼저 맞춘 뒤 자동취소. 맞추기에 실패해도 자동취소와 알림은 실행한다
    await matchPending(env, wait).catch((e) => console.error('입금 맞추기 오류', e))
    await scheduled(env, wait)
  },
} satisfies ExportedHandler<Env>
