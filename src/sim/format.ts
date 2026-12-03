/** 큰 숫자 표기: 1.23K → 45.6M → 7.80B → 1.50T → 2.00aa, ab … az, ba … (1000배마다). 유효숫자 3자리, 내림 */
const NAMED = ['', 'K', 'M', 'B', 'T'];

function unitName(k: number): string {
  if (k < NAMED.length) return NAMED[k]!;
  const j = k - NAMED.length;
  return String.fromCharCode(97 + Math.floor(j / 26)) + String.fromCharCode(97 + (j % 26));
}

function floorTo(v: number, decimals: number): string {
  const p = 10 ** decimals;
  return (Math.floor(v * p + 1e-7) / p).toFixed(decimals);
}

export function formatNum(n: number): string {
  if (Number.isNaN(n) || n <= 0) return '0';
  if (!Number.isFinite(n)) return '∞';
  if (n < 1000) return String(Math.floor(n));
  let k = Math.floor(Math.log10(n) / 3);
  let m = n / 1000 ** k;
  if (m >= 1000) { k++; m /= 1000; }
  else if (m < 1) { k--; m *= 1000; }
  const decimals = m < 10 ? 2 : m < 100 ? 1 : 0;
  return floorTo(m, decimals) + unitName(k);
}

/** 배율 표기: 1000 미만은 유효숫자 3자리 그대로 (2.5, 1.15, 15.6), 그 위는 formatNum */
export function formatMult(m: number): string {
  return m < 1000 ? String(Number(m.toPrecision(3))) : formatNum(m);
}

/** 확률 1/n을 퍼센트로 (% 기호 없이): 10% 이상 정수, 1% 이상 소수 한 자리, 그 아래는 유효숫자 2자리 (0.025, 0.0067) */
export function formatPct(oneIn: number): string {
  const p = 100 / Math.max(1, oneIn);
  if (p >= 10) return String(Math.round(p));
  if (p >= 1) return String(Number(p.toFixed(1)));
  const d = Math.min(12, Math.ceil(-Math.log10(p)) + 1);
  return p.toFixed(d).replace(/0+$/, '').replace(/\.$/, '');
}
