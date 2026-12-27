import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  LocalJwtVerifier,
  parseAccessTokenFromAuthCookies,
} from "../src/lib/supabase/local-jwt";

function makeJwt(privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"], header: Record<string, unknown>, payload: Record<string, unknown>) {
  const h = Buffer.from(JSON.stringify(header)).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = sign("sha256", Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${h}.${p}.${sig.toString("base64url")}`;
}

test("LocalJwtVerifier verifies valid ES256 token and rejects tampering, expiry and wrong audience", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  jwk.kid = "test-kid-1";
  jwk.alg = "ES256";

  let fetchCalls = 0;
  const mockFetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  }) as typeof fetch;

  const verifier = new LocalJwtVerifier("https://example.supabase.co/auth/v1/.well-known/jwks.json", {
    fetchImpl: mockFetch,
  });

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", typ: "JWT", kid: "test-kid-1" };
  const valid = makeJwt(privateKey, header, {
    sub: "user-123",
    aud: "authenticated",
    exp: now + 3600,
    email: "u@example.com",
  });

  const v1 = await verifier.verify(valid);
  assert.equal(v1?.sub, "user-123");
  await verifier.verify(valid);
  assert.equal(fetchCalls, 1, "JWKS should be cached in memory across calls");

  // Tampered payload (different sub, original signature)
  const [h, , s] = valid.split(".");
  const forgedP = Buffer.from(
    JSON.stringify({ sub: "attacker", aud: "authenticated", exp: now + 3600 })
  ).toString("base64url");
  assert.equal(await verifier.verify(`${h}.${forgedP}.${s}`), null);

  // Expired token
  const expired = makeJwt(privateKey, header, { sub: "user-123", aud: "authenticated", exp: now - 10 });
  assert.equal(await verifier.verify(expired), null);

  // Wrong audience
  const wrongAud = makeJwt(privateKey, header, { sub: "user-123", aud: "service_role", exp: now + 3600 });
  assert.equal(await verifier.verify(wrongAud), null);

  // Non-ES256 algorithm header
  const hsHeader = { alg: "HS256", kid: "test-kid-1" };
  const wrongAlg = makeJwt(privateKey, hsHeader, { sub: "user-123", aud: "authenticated", exp: now + 3600 });
  assert.equal(await verifier.verify(wrongAlg), null);
});

test("parseAccessTokenFromAuthCookies handles base64- cookies, chunks and plain objects", () => {
  const fakeJwt = "eyJhbGciOiJFUzI1NiIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ1In0.sig";
  const arrStr = JSON.stringify([fakeJwt, "refresh-token", null]);
  const b64 = Buffer.from(arrStr, "utf8").toString("base64url");
  const encoded = encodeURIComponent("base64-" + b64);

  assert.equal(
    parseAccessTokenFromAuthCookies([{ name: "sb-proj-auth-token", value: encoded }]),
    fakeJwt
  );

  // Chunked cookies out of order
  const mid = Math.floor(encoded.length / 2);
  assert.equal(
    parseAccessTokenFromAuthCookies([
      { name: "sb-proj-auth-token.1", value: encoded.slice(mid) },
      { name: "sb-proj-auth-token.0", value: encoded.slice(0, mid) },
    ]),
    fakeJwt
  );

  assert.equal(
    parseAccessTokenFromAuthCookies([{ name: "sb-proj-auth-token", value: JSON.stringify({ access_token: fakeJwt }) }]),
    fakeJwt
  );

  assert.equal(parseAccessTokenFromAuthCookies([]), null);
  assert.equal(parseAccessTokenFromAuthCookies([{ name: "sb-proj-auth-token", value: "garbage" }]), null);
});
