import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LOCAL_AGENT_ENV = join(process.cwd(), "data", "local-agent.env");

export function readLocalAgentToken(): string | undefined {
  if (process.env.TESSYR_AGENT_TOKEN?.trim()) return process.env.TESSYR_AGENT_TOKEN.trim();
  if (!existsSync(LOCAL_AGENT_ENV)) return undefined;
  const match = readFileSync(LOCAL_AGENT_ENV, "utf8").match(/^TESSYR_AGENT_TOKEN=(.+)$/m);
  return match?.[1]?.trim() || undefined;
}

export function hasValidAgentBearer(authorization: string | undefined): boolean {
  const expected = readLocalAgentToken();
  const received = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
  if (!expected || !received) return false;
  const expectedHash = createHash("sha256").update(expected).digest();
  const receivedHash = createHash("sha256").update(received).digest();
  return timingSafeEqual(expectedHash, receivedHash);
}

export function localAgentSetupPath(): string {
  return LOCAL_AGENT_ENV;
}
