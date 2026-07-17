export const CANARIES = {
  authorization: "reproatlas-authorization-canary-37c3",
  cookie: "reproatlas-cookie-canary-28b2",
  secret: "reproatlas-secret-canary-19a1",
  token: "reproatlas-token-canary-46d4"
} as const;

export const CANARY_VALUES = Object.values(CANARIES);

export function findLeakedCanaries(serializedEvidence: string): string[] {
  return CANARY_VALUES.filter((canary) => serializedEvidence.includes(canary));
}
