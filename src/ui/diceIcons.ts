/**
 * 주사위 그림 굽기 (참고작: 반짝이는 금 주사위 + 흰 주사위): 둥근 정육면체 + 눈을 작은 오프스크린 렌더러로 1~6면 한 장씩.
 * 처음 한 번만, 끝나면 renderer.dispose() + forceContextLoss() (WebGL 컨텍스트 수 제한, 메모리 체크리스트).
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export type DiceIcons = { gold: string[]; white: string[] };
let cache: DiceIcons | null = null;

// 표준 주사위: 마주 보는 면 합 7. 면 = [축, 부호]
const FACES: Array<{ v: number; n: THREE.Vector3; u: THREE.Vector3; w: THREE.Vector3 }> = [
  { v: 1, n: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), w: new THREE.Vector3(0, 1, 0) },
  { v: 6, n: new THREE.Vector3(0, 0, -1), u: new THREE.Vector3(-1, 0, 0), w: new THREE.Vector3(0, 1, 0) },
  { v: 3, n: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 0, -1), w: new THREE.Vector3(0, 1, 0) },
  { v: 4, n: new THREE.Vector3(-1, 0, 0), u: new THREE.Vector3(0, 0, 1), w: new THREE.Vector3(0, 1, 0) },
  { v: 2, n: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), w: new THREE.Vector3(0, 0, -1) },
  { v: 5, n: new THREE.Vector3(0, -1, 0), u: new THREE.Vector3(1, 0, 0), w: new THREE.Vector3(0, 0, 1) },
];
const P = 0.26;
const PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-P, P], [P, -P]],
  3: [[-P, P], [0, 0], [P, -P]],
  4: [[-P, P], [P, P], [-P, -P], [P, -P]],
  5: [[-P, P], [P, P], [0, 0], [-P, -P], [P, -P]],
  6: [[-P, P], [P, P], [-P, 0], [P, 0], [-P, -P], [P, -P]],
};
// 그 면이 카메라(+z)를 보게 하는 회전
const SHOW: Record<number, THREE.Euler> = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(0, Math.PI, 0), 3: new THREE.Euler(0, -Math.PI / 2, 0),
  4: new THREE.Euler(0, Math.PI / 2, 0), 2: new THREE.Euler(Math.PI / 2, 0, 0), 5: new THREE.Euler(-Math.PI / 2, 0, 0),
};

function buildDie(body: THREE.Material, pip: THREE.Material, pipGeo: THREE.BufferGeometry, boxGeo: THREE.BufferGeometry): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(boxGeo, body));
  for (const f of FACES) {
    for (const [a, b] of PIPS[f.v]!) {
      const m = new THREE.Mesh(pipGeo, pip);
      m.position.copy(f.n).multiplyScalar(0.5).addScaledVector(f.u, a).addScaledVector(f.w, b);
      m.lookAt(m.position.clone().add(f.n));
      m.scale.set(1, 1, 0.35);
      g.add(m);
    }
  }
  return g;
}

export function diceIcons(): DiceIcons {
  if (cache) return cache;
  const S = 160;
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(S, S, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#806040', 1.6));
  const key = new THREE.DirectionalLight('#ffffff', 2.4);
  key.position.set(-1.5, 2.5, 3);
  scene.add(key);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  cam.position.set(0, 0, 3.4);
  const boxGeo = new RoundedBoxGeometry(1, 1, 1, 5, 0.17);
  const pipGeo = new THREE.SphereGeometry(0.085, 16, 10);
  const pipMat = new THREE.MeshStandardMaterial({ color: '#2b2140', roughness: 0.4 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#ffd23a', metalness: 0.3, roughness: 0.25, emissive: '#7a5200', emissiveIntensity: 0.35 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 });
  const out: DiceIcons = { gold: [''], white: [''] };
  for (const [kind, mat] of [['gold', goldMat], ['white', whiteMat]] as const) {
    const die = buildDie(mat, pipMat, pipGeo, boxGeo);
    const tilt = new THREE.Group();
    tilt.add(die);
    // 윗면·오른쪽 면이 조금 보이게 기울임 (참고작 주사위처럼 입체)
    tilt.rotation.set(0.42, -0.5, 0.05);
    scene.add(tilt);
    for (let v = 1; v <= 6; v++) {
      die.rotation.copy(SHOW[v]!);
      r.render(scene, cam);
      out[kind].push(canvas.toDataURL('image/png'));
    }
    scene.remove(tilt);
  }
  boxGeo.dispose(); pipGeo.dispose(); pipMat.dispose(); goldMat.dispose(); whiteMat.dispose();
  r.dispose();
  r.forceContextLoss();
  cache = out;
  return out;
}
