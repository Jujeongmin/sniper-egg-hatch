// 남의 플레이어 표시 규칙 (순수 계산, three.js·i18n 없음 → node 테스트).

/** 계정 문자열 → 0..1 (같은 계정은 늘 같은 값). 화면에 계정을 내지 않고 자리만 정함 */
export function accountUnit(account: string): number {
  let h = 2166136261;
  for (let i = 0; i < account.length; i++) {
    h ^= account.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}
