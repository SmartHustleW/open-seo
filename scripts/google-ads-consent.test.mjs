import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { consent } from "./google-ads-consent.mjs";

test("loopback rejects foreign state and exchanges the approved code using PKCE", async () => {
  const client = {
    client_id: "test.apps.googleusercontent.com",
    client_secret: "private",
  };
  let auth;
  let browser;
  const token = await consent(
    client,
    (url) => {
      auth = new URL(url).searchParams;
      browser = (async () => {
        const back = new URL(auth.get("redirect_uri"));
        assert.equal(back.hostname, "127.0.0.1");
        assert.equal(auth.has("client_secret"), false);
        back.searchParams.set("code", "example");
        back.searchParams.set("state", "invalid");
        assert.equal((await fetch(back)).status, 400);
        back.searchParams.set("state", auth.get("state"));
        assert.equal((await fetch(back)).status, 200);
      })();
    },
    async (url, { body }) => {
      assert.equal(url, "https://oauth2.googleapis.com/token");
      assert.equal(body.get("code"), "example");
      assert.equal(
        createHash("sha256")
          .update(body.get("code_verifier"))
          .digest("base64url"),
        auth.get("code_challenge"),
      );
      return Response.json({
        scope: "https://www.googleapis.com/auth/adwords",
        refresh_token: "test-token",
      });
    },
  );
  await browser;
  assert.equal(token, "test-token");
});
