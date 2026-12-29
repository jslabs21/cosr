import { ref } from 'vue'
import { api } from './api'
/** 고객 문의 전화. 관리자가 운영 설정에 넣은 값이며, 비어 있으면 화면에 나오지 않는다. 저장소가 공개라 번호를 소스에 적지 않는다 */
const tel = ref('')
let asked = false
export function useTel() {
  if (!asked) {
    asked = true
    // 전화번호가 없어도 화면은 쓸 수 있으므로 실패를 알리지 않고, 다음 화면에서 다시 조회한다
    api.get<{ contact_phone?: string }>('/home').then((r) => { tel.value = r.contact_phone ?? '' }, () => { asked = false })
  }
  return tel
}
