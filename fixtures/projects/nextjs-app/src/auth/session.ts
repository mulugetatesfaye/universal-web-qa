export interface Session {
  userId: string;
}

export function getSession(): Session | undefined {
  return undefined;
}
