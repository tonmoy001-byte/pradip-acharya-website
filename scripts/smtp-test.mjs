import fs from "node:fs";
const env = {};
for (const line of fs.readFileSync("H:/website/.env.local","utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const nodemailer = (await import("nodemailer")).default;
const user = env.GMAIL_USER;
const pass = env.GMAIL_APP_PASSWORD;
function info(label, v){ console.log(label, "set=", !!v, "len=", v ? v.length : 0, "hasWS=", v ? /^\s|\s$/.test(v) : false, "hasInternalSpace=", v ? /\s/.test(v) : false, "hasQuotes=", v ? /["']/.test(v) : false); }
info("GMAIL_USER", user);
info("GMAIL_APP_PASSWORD", pass);
info("APP_URL", env.APP_URL);
info("NEXT_PUBLIC_SITE_URL", env.NEXT_PUBLIC_SITE_URL);

for (const cfg of [
  { port: 587, secure: false, label: "587/starttls" },
  { port: 465, secure: true, label: "465/tls" },
]) {
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: cfg.port, secure: cfg.secure, auth: { user, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000 });
  try {
    await t.verify();
    console.log(cfg.label, "=> SUCCESS");
  } catch (e) {
    console.log(cfg.label, "=> FAIL", "code=", e.code, "responseCode=", e.responseCode, "message=", String(e.message).replace(/\r?\n/g, " | ").slice(0, 200));
  }
}