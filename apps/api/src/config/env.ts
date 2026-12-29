import * as fs from "fs";
import * as path from "path";

// Load root monorepo .env (and local .env) cleanly if variables are not already in process.env
function loadDotEnvFiles() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(__dirname, "../../../../.env"),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key) {
          if (key === "AI_MODEL" || key === "AI_BASE_URL" || key === "GEMINI_API_KEY" || key === "AI_API_KEY" || process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
    } catch {
      // ignore read errors
    }
  }
}

loadDotEnvFiles();

export const ENV = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 4000,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@localhost:5433/gym_system?schema=public",
  JWT_SECRET: process.env.JWT_SECRET || "gym-system-super-secret-jwt-key",
  JWT_REFRESH_SECRET:
    process.env.JWT_REFRESH_SECRET || "gym-system-super-secret-refresh-key",
  NODE_ENV: process.env.NODE_ENV || "development",
  AI_API_KEY:
    process.env.AI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.DEEPSEEK_API_KEY ||
    "",
  AI_BASE_URL:
    process.env.AI_BASE_URL ||
    "https://generativelanguage.googleapis.com/v1beta/openai",
  AI_MODEL: process.env.AI_MODEL || "gemini-3.5-flash-lite",
  KASHIER_MERCHANT_ID: process.env.KASHIER_MERCHANT_ID || "",
  KASHIER_API_KEY: process.env.KASHIER_API_KEY || "",
  KASHIER_SECRET_KEY:
    process.env.KASHIER_SECRET_KEY || process.env.KASHIER_API_KEY || "",
  KASHIER_MODE:
    process.env.KASHIER_MODE === "live" ? ("live" as const) : ("test" as const),
  MEMBER_PORTAL_URL: process.env.MEMBER_PORTAL_URL || "http://localhost:3002",
  API_PUBLIC_URL: process.env.API_PUBLIC_URL || "http://localhost:4000",
};
