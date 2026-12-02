// 서버 코드(server/src/server.ts)를 로컬 모드로 브라우저에서 import할 때의 타입 (실제 값은 net/LocalServer.ts가 넣음)
declare const $sender: { account: string; roomId: string | null };
declare const $global: {
  getMyState(): Promise<Record<string, unknown> | null>;
  updateMyState(patch: Record<string, unknown>): Promise<void>;
  updateUserState(account: string, patch: Record<string, unknown>): Promise<void>;
};
declare function $lock<T>(key: string, fn: () => Promise<T>): Promise<T>;
