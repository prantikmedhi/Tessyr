import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const path = join(process.cwd(), "data", "local-agent.env");
const rotate = process.argv.includes("--rotate");

if (existsSync(path) && !rotate) {
  console.error(`A local agent credential already exists at ${path}. Use npm run setup:agent -- --rotate to rotate it.`);
  process.exit(0);
}

mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
writeFileSync(path, `TESSYR_AGENT_TOKEN=${randomBytes(32).toString("base64url")}\n`, { encoding: "utf8", mode: 0o600 });
console.error(`Local agent credential ${rotate ? "rotated" : "created"} at ${path}. Its value was intentionally not printed.`);
