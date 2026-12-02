// 서버 코드(server/src/*.ts)를 로컬 모드로 브라우저에서 import할 때의 타입 (실제 값은 net/LocalServer.ts가 넣음).
// 서버 쪽 정확한 타입은 server/tsconfig(gameserver-node types)가 검사함. 여기서는 클라이언트 빌드가 통과할 만큼만.
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const $sender: { account: string; roomId: string | null };
declare const $global: any;
declare const $room: any;
declare function $lock<T>(key: string, fn: () => Promise<T>): Promise<T>;
