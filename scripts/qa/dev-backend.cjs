// Local browser QA: backend on :3080 against prisma/browser.db with no real provider keys.
const { spawn } = require("child_process");
const path = require("path");
const env = { ...process.env,
  DATABASE_URL: "file:./browser.db", JWT_SECRET: "local-browser-qa-only-secret-0123456789abcdef", NODE_ENV: "development",
  NEXT_PUBLIC_APP_URL: "http://localhost:3080", APP_URL: "http://localhost:3080", UI_V2_ORIGIN: "http://127.0.0.1:3081",
  UI_V2_PROFILE_ENABLED: "1", UI_V2_FINAL_MODULES_ENABLED: "1", UI_V2_TRADE_ENABLED: "1", UI_V2_SOCIAL_ENABLED: "1", UI_V2_CALL_CENTER_ENABLED: "1", UI_V2_SEO_ENABLED: "1", UI_V2_LEADS_ENABLED: "1",
  TRADE_ENABLED: "1", TRADE_MODULE_ENABLED: "1",
};
for (const k of Object.keys(env)) if (/API_KEY|SECRET_KEY|TOKEN|ZARINPAL|KAVENEGAR|SMTP|RESEND/.test(k) && k !== "JWT_SECRET") delete env[k];
const next = path.resolve(__dirname, "../../node_modules/next/dist/bin/next");
spawn(process.execPath, [next, "dev", "--webpack", "--port", "3080"], { cwd: path.resolve(__dirname, "../.."), env, stdio: "inherit" });
