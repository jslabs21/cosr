import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { fillGuide, findGuide, GUIDE, GUIDE_CATS, GUIDE_DEFAULTS } from '../web/src/lib/guide.ts'
import { ADMIN_MENU } from '../web/src/lib/menu.ts'

const texts = GUIDE.flatMap((t) => [t.title, t.summary, ...t.steps.map((s) => s.text), ...(t.notes ?? [])])

test('가이드의 화면 링크는 실제 메뉴에 있고, 메뉴는 모두 라우터에 있다', () => {
  const menu = ADMIN_MENU.flatMap((g) => g.items.map(([to]) => to)), router = readFileSync('web/src/router.ts', 'utf8')
  expect(GUIDE.flatMap((t) => t.steps.flatMap((s) => (s.to && !menu.includes(s.to) ? [s.to] : [])))).toEqual([])
  expect(menu.filter((to) => !router.includes(`r('${to}',`))).toEqual([])
})

test('가이드에 적은 [버튼·탭 이름]은 화면 소스에 있다', () => {
  const src = readdirSync('web/src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.vue')).map((f) => readFileSync(join('web/src', f), 'utf8')).join('\n')
  const names = [...new Set(texts.flatMap((t) => [...t.matchAll(/\[(.+?)\]/g)].map((m) => m[1])))]
  expect(names.length).toBeGreaterThan(20)
  // 버튼 글자(>이름<)이거나 코드 속 문자열('이름')
  expect(names.filter((n) => !src.includes(`>${n}<`) && !src.includes(`'${n}'`))).toEqual([])
})

test('제목은 겹치지 않고 분류마다 주제가 있으며, 설정값이 모두 채워진다', () => {
  expect(new Set(GUIDE.map((t) => t.title)).size).toBe(GUIDE.length)
  expect(GUIDE_CATS.filter((c) => !GUIDE.some((t) => t.cat === c))).toEqual([])
  const keys = texts.flatMap((t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))
  expect(keys.filter((k) => !(k in GUIDE_DEFAULTS))).toEqual([])
  const due = fillGuide(GUIDE, { DEPOSIT_DUE_HOURS: '3' }).find((t) => t.title.startsWith('입금기한'))!
  expect(due.summary).toContain('신청 후 3시간')
})

test('검색: 제목만 찾고, 내용도 검색을 켜면 본문까지 찾는다', () => {
  expect(findGuide(GUIDE, '비밀번호리셋', false).map((t) => t.title)).toEqual(['비밀번호 리셋'])
  expect(findGuide(GUIDE, '도어락', false)).toEqual([])
  expect(findGuide(GUIDE, '도어락', true)).toHaveLength(1)
  expect(findGuide(GUIDE, '', false)).toHaveLength(GUIDE.length)
})
