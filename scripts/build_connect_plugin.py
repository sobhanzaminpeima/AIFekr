"""Builds the AIFekr ChatGPT plugin ZIP deterministically and validates it.
Usage: python -I scripts/build_connect_plugin.py   ->  dist/aifekr-plugin-<version>[-draft].zip + .sha256 + report
Checks: JSON parses, required listing fields and length limits, ./ asset paths exist, no forbidden files
(hooks, apps, .env, keys), no secret-looking strings, no placeholder left (else the ZIP is labelled draft)."""
import hashlib, json, os, re, sys, zipfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "release", "aifekr-plugin")
DIST = os.path.join(ROOT, "dist")
FORBIDDEN = re.compile(r"(^|/)(\.env.*|.*\.pem|.*\.key|hooks?(/|\.json)|\.app\.json|apps/)", re.I)
SECRET = re.compile(r"(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|client_secret|password\s*[:=])", re.I)

errors, warnings = [], []
files = sorted(os.path.relpath(os.path.join(d, f), SRC).replace(os.sep, "/") for d, _, fs in os.walk(SRC) for f in fs)
for f in files:
    if FORBIDDEN.search(f): errors.append(f"forbidden file in package: {f}")
    if f.endswith((".json", ".md", ".svg")) and SECRET.search(open(os.path.join(SRC, f), encoding="utf-8").read()): errors.append(f"secret-like text in {f}")

plugin = json.load(open(os.path.join(SRC, "plugin.json"), encoding="utf-8"))
mcp = json.load(open(os.path.join(SRC, "mcp.json"), encoding="utf-8"))
oa = plugin.get("extensions", {}).get("com.openai", {})
ui = oa.get("interface", {})
if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", plugin.get("name", "")) or len(plugin["name"]) > 64: errors.append("name must be kebab-case <=64")
for k in ["displayName", "shortDescription", "longDescription", "developerName", "category", "websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL", "logo", "composerIcon"]:
    if not ui.get(k): errors.append(f"interface.{k} missing")
if len(ui.get("displayName", "")) > 30: errors.append("displayName > 30")
if len(ui.get("shortDescription", "")) > 30: errors.append("shortDescription > 30")
if len(ui.get("longDescription", "")) > 4000: errors.append("longDescription > 4000")
if len(plugin.get("keywords", [])) > 25: errors.append("keywords > 25")
for k in ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]:
    if not str(ui.get(k, "")).startswith("https://"): errors.append(f"{k} must be https")
for k in ["logo", "composerIcon"]:
    p = ui.get(k, "")
    if not p.startswith("./") or p[2:] not in files: errors.append(f"{k} path missing: {p}")
skill = oa.get("onboardingSkill", "")
if not skill.startswith("./") or skill[2:] not in files: errors.append("onboardingSkill path missing")
servers = mcp.get("mcpServers", {})
if len(servers) != 1: errors.append("exactly one MCP server required")
for s in servers.values():
    if s.get("type") != "streamable-http" or not s.get("url", "").startswith("https://"): errors.append("MCP server must be streamable-http over https")
    if s.get("headers"): errors.append("custom headers are not allowed")
auth = oa.get("auth", {})
if auth.get("type") != "oauth" or "clientSecret" in json.dumps(auth): errors.append("auth must be oauth without clientSecret")
tc = oa.get("review", {}).get("test_cases", {})
if len(tc.get("positive", [])) < 5 or len(tc.get("negative", [])) < 3: errors.append("need 5 positive and 3 negative test cases")
raw = json.dumps(plugin)
if "OWNER_ACTION_REQUIRED" in raw: warnings.append("placeholder values remain (demo_recording_url) - package is a DRAFT")
if not oa.get("publication", {}).get("countries"): warnings.append("publication.countries empty - owner must choose countries")

if errors:
    print("INVALID"); [print(" -", e) for e in errors]; sys.exit(1)
os.makedirs(DIST, exist_ok=True)
name = f"aifekr-plugin-{plugin['version']}{'-draft' if warnings else ''}.zip"
out = os.path.join(DIST, name)
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        info = zipfile.ZipInfo(f, date_time=(2026, 1, 1, 0, 0, 0)); info.external_attr = 0o644 << 16; info.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(info, open(os.path.join(SRC, f), "rb").read())
digest = hashlib.sha256(open(out, "rb").read()).hexdigest()
open(out + ".sha256", "w").write(f"{digest}  {name}\n")
report = {"zip": name, "sha256": digest, "files": files, "warnings": warnings, "status": "draft" if warnings else "submission_candidate"}
open(os.path.join(DIST, "aifekr-plugin-validation.json"), "w").write(json.dumps(report, indent=2))
print(json.dumps(report, indent=2))
