export function useRouter() { return { push: (u) => (globalThis.__pushed ||= []).push(u), refresh() {} }; }
