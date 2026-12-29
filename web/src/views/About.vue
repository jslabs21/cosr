<script setup lang="ts">
import SitePage from '../components/SitePage.vue'
// 회사 소개 문구는 임시. 상호와 소개글이 정해지면 바꾼다
const WAYS = [
  { to: '/rooms', name: '회의실', unit: '하루', text: '날짜를 고르면 그날 자정까지 회의실을 씁니다.' },
  { to: '/spaces/open', name: '오픈룸', unit: '하루·월', text: '라운지에서 내 자리를 정해 이용 기간 동안 같은 자리에 앉습니다.' },
  { to: '/spaces/private', name: '프라이빗룸', unit: '하루·월', text: '문이 있는 개인 사무실입니다. 두 사람이 함께 쓸 수 있습니다.' },
]
</script>
<template>
  <SitePage title="About us" lead="필요한 만큼 빌려 쓰는 사무 공간입니다. 회의실과 내 자리, 개인 사무실이 한곳에 있습니다.">
    <img src="/img/lounge.webp" alt="긴 공용 테이블과 화분, 벽 쪽 개별 책상이 있는 라운지" />
    <section>
      <h2>이렇게 쓸 수 있습니다</h2>
      <ul>
        <li v-for="w in WAYS" :key="w.to"><RouterLink :to="w.to"><b>{{ w.name }}</b><span class="sub">{{ w.unit }}</span><span>{{ w.text }}</span></RouterLink></li>
      </ul>
    </section>
    <section>
      <h2>직접 예약하는 무인 공간</h2>
      <p>빈 날짜와 빈 자리를 확인하고 신청하는 일을 모두 이 사이트에서 합니다. 입금이 확인되면 예약이 확정되고 알림으로 알려 드립니다.</p>
      <RouterLink class="more-link" to="/price">요금과 이용 방법 보기</RouterLink>
    </section>
  </SitePage>
</template>
<style scoped>
img { width: 100%; aspect-ratio: 16 / 8; object-fit: cover; border-radius: var(--r-l); }
section { display: grid; gap: 12px; } section p { max-width: 60ch; } .more-link { justify-self: start; }
ul { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
li { border-bottom: 1px solid var(--line); }
li a { display: grid; grid-template-columns: 120px 80px minmax(0, 1fr); gap: 4px 16px; padding: 16px 8px; text-decoration: none; } li a:hover { background: var(--hover); } li a:hover b { color: var(--main); }
@media (max-width: 760px) { li a { grid-template-columns: auto 1fr; } li a > :last-child { grid-column: 1 / -1; } }
</style>
