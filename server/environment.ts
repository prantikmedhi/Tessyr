import { config } from "dotenv";

// Local overrides come first; inherited process variables are never replaced.
config({ path: [".env.local", ".env"], quiet: true });
