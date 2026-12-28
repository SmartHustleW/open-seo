// Run on the operator's computer with a Google OAuth desktop client.
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const scope = "https://www.googleapis.com/auth/adwords";
const nonce = () => randomBytes(32).toString("base64url");

export async function consent(client, onReady, exchange = fetch) {
  const verifier = nonce();
  const state = nonce();
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const host = "127.0.0.1:" + server.address().port;
  const redirect = "http://" + host + "/";
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirect,
    scope,
    state,
    response_type: "code",
    access_type: "offline",
    prompt: "select_account consent",
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  let timer;
  try {
    const code = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Consent expired")), 300_000);
      let consumed = false;
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        if (
          consumed ||
          req.method !== "GET" ||
          req.headers.host !== host ||
          !req.url?.startsWith("/?")
        ) {
          res.writeHead(404).end();
          return;
        }
        const params = new URL(req.url, redirect).searchParams;
        if (params.get("state") !== state) {
          res.writeHead(400).end("Invalid state");
          return;
        }
        consumed = true;
        res.end(
          "Return to your terminal to check the result. You can close this page.",
        );
        if (params.get("code") && !params.has("error"))
          resolve(params.get("code"));
        else reject(new Error("Consent declined"));
      });
      onReady(auth.href);
    });
    const response = await exchange("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        code,
        client_id: client.client_id,
        client_secret: client.client_secret,
        grant_type: "authorization_code",
        redirect_uri: redirect,
        code_verifier: verifier,
      }),
    });
    if (!response.ok) throw new Error("Consent failed");
    const data = await response.json();
    if (!data.scope?.split(" ").includes(scope) || !data.refresh_token)
      throw new Error("Missing grant");
    return data.refresh_token;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

function valid(text) {
  return typeof text === "string" && /^[a-zA-Z0-9._~+/=-]+$/.test(text);
}
async function main() {
  const { installed } = JSON.parse(await readFile(process.argv[2], "utf8"));
  if (!valid(installed?.client_id) || !valid(installed?.client_secret))
    throw new Error("Desktop client required");
  const refresh = await consent(installed, (url) =>
    console.log("Open in your local browser within five minutes.\n" + url),
  );
  if (!valid(refresh)) throw new Error("Invalid refresh token");
  const folder = join(homedir(), ".config", "openseo");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, "google-ads.env");
  await writeFile(
    path,
    [
      "GOOGLE_ADS_CLIENT_ID=" + installed.client_id,
      "GOOGLE_ADS_CLIENT_SECRET=" + installed.client_secret,
      "GOOGLE_ADS_REFRESH_TOKEN=" + refresh,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  console.log("Saved OAuth settings to " + path + ". Keep this file private.");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error(
      "Consent incomplete. Check the desktop client JSON, account access and whether ~/.config/openseo/google-ads.env already exists. No file is overwritten.",
    );
    process.exitCode = 1;
  });
}
