import assert from "node:assert/strict";
import test from "node:test";

import {
  detectIdentifierType,
  encryptPasscodeSessionEnvelope,
  getPasscodeStatusLabel,
  hashPasscode,
  is6DigitNumeric,
  isDifferentFromCurrentPasscode,
  isRepetitivePasscode,
  reencryptSessionWithDek,
  sealSessionForTerminalEnvelope,
  sealSessionWithPublicKey,
  unwrapPasscodeSessionEnvelope,
  validatePasscodeChange,
  validatePasscodeInputs,
  verifyPasscodeHash,
} from "./passcodeUtils.js";

test("is6DigitNumeric verifies exact 6 numeric digits", () => {
  assert.equal(is6DigitNumeric("123456"), true);
  assert.equal(is6DigitNumeric("000000"), true);
  assert.equal(is6DigitNumeric("987654"), true);

  assert.equal(is6DigitNumeric("12345"), false);
  assert.equal(is6DigitNumeric("1234567"), false);
  assert.equal(is6DigitNumeric("abcdef"), false);
  assert.equal(is6DigitNumeric("12a456"), false);
  assert.equal(is6DigitNumeric(""), false);
  assert.equal(is6DigitNumeric(null), false);
});

test("isRepetitivePasscode detects repeating digit patterns", () => {
  assert.equal(isRepetitivePasscode("111111"), true);
  assert.equal(isRepetitivePasscode("000000"), true);
  assert.equal(isRepetitivePasscode("999999"), true);

  assert.equal(isRepetitivePasscode("123456"), false);
  assert.equal(isRepetitivePasscode("112233"), false);
  assert.equal(isRepetitivePasscode("111112"), false);
});

test("validatePasscodeInputs checks length, confirmation, and security", () => {
  assert.equal(
    validatePasscodeInputs("12345", "12345"),
    "Passcode must be exactly 6 numeric digits."
  );

  assert.equal(
    validatePasscodeInputs("123456", "654321"),
    "The confirmed passcode does not match."
  );

  assert.equal(
    validatePasscodeInputs("111111", "111111"),
    "Please choose a more secure passcode (avoid repeating numbers like 111111)."
  );

  assert.equal(validatePasscodeInputs("482910", "482910"), "");
});

test("detectIdentifierType differentiates phone numbers from emails", () => {
  assert.equal(detectIdentifierType("09123456789"), "phone");
  assert.equal(detectIdentifierType("+639123456789"), "phone");
  assert.equal(detectIdentifierType("juan@gmail.com"), "email");
  assert.equal(detectIdentifierType("admin@naga.gov.ph"), "email");
  assert.equal(detectIdentifierType(""), "empty");
});

test("getPasscodeStatusLabel returns appropriate status string", () => {
  assert.equal(getPasscodeStatusLabel(true), "Active");
  assert.equal(getPasscodeStatusLabel(false), "Not configured");
});

test("hashPasscode and verifyPasscodeHash correctly hash and verify passcodes", async () => {
  const hash = await hashPasscode("827601");
  assert.ok(hash.includes(":"));
  assert.ok(hash.startsWith("pbkdf2$210000$"), "New hashes must use PBKDF2 210k format");

  const matches = await verifyPasscodeHash("827601", hash);
  assert.equal(matches, true);

  const incorrect = await verifyPasscodeHash("123456", hash);
  assert.equal(incorrect, false);

  const empty = await verifyPasscodeHash("", hash);
  assert.equal(empty, false);
});

test("verifyPasscodeHash maintains backward compatibility with legacy SHA-256 hashes", async () => {
  const salt = "0102030405060708090a0b0c0d0e0f10";
  const data = new TextEncoder().encode(`${salt}:827601`);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const legacyHash = `${salt}:${hex}`;

  assert.equal(await verifyPasscodeHash("827601", legacyHash), true);
  assert.equal(await verifyPasscodeHash("000000", legacyHash), false);
});

test("isDifferentFromCurrentPasscode detects matching previous passcode", async () => {
  const currentHash = await hashPasscode("827601");

  // Same passcode must return false (not different)
  const isDifferentSame = await isDifferentFromCurrentPasscode("827601", currentHash);
  assert.equal(isDifferentSame, false);

  // Different passcode must return true
  const isDifferentNew = await isDifferentFromCurrentPasscode("918273", currentHash);
  assert.equal(isDifferentNew, true);

  // If no current hash exists (first-time setup), it is considered different
  const noHashResult = await isDifferentFromCurrentPasscode("827601", "");
  assert.equal(noHashResult, true);
});

test("validatePasscodeChange prevents reusing previous passcode", async () => {
  const currentHash = await hashPasscode("827601");

  // Reusing the same passcode gives specific error
  const reuseError = await validatePasscodeChange("827601", "827601", currentHash);
  assert.equal(reuseError, "New passcode must be different from your current passcode.");

  // Mismatched confirm
  const mismatchError = await validatePasscodeChange("918273", "918274", currentHash);
  assert.equal(mismatchError, "The confirmed passcode does not match.");

  // Valid and different passcode passes
  const validResult = await validatePasscodeChange("918273", "918273", currentHash);
  assert.equal(validResult, "");
});

test("encryptPasscodeSessionEnvelope wraps refresh token with WebCrypto and rotates via DEK without PIN", async () => {
  const sealed = await encryptPasscodeSessionEnvelope("482910", {
    access_token: "jwt-old",
    refresh_token: "ref-secret-1",
    expires_at: 1800000000,
  });

  assert.ok(sealed?.envelope);
  assert.ok(sealed?.dekKey);
  assert.equal(sealed.envelope.version, 1);
  assert.equal(JSON.stringify(sealed.envelope).includes("ref-secret-1"), false);

  // Wrong passcode must fail unwrap
  await assert.rejects(() => unwrapPasscodeSessionEnvelope("999999", sealed.envelope));

  // Correct passcode unwraps DEK + tokens
  const unwrapped = await unwrapPasscodeSessionEnvelope("482910", sealed.envelope);
  assert.equal(unwrapped.session.refresh_token, "ref-secret-1");
  assert.equal(unwrapped.session.access_token, "jwt-old");

  // Re-encrypt rotated refresh token with unlocked DEK without needing PIN
  const rotatedEnvelope = await reencryptSessionWithDek(unwrapped.dekKey, sealed.envelope, {
    access_token: "jwt-new",
    refresh_token: "ref-secret-2",
    expires_at: 1800003600,
  });
  assert.equal(JSON.stringify(rotatedEnvelope).includes("ref-secret-2"), false);

  const unwrappedRotated = await unwrapPasscodeSessionEnvelope("482910", rotatedEnvelope);
  assert.equal(unwrappedRotated.session.refresh_token, "ref-secret-2");
  assert.equal(unwrappedRotated.session.access_token, "jwt-new");
});

test("sealSessionWithPublicKey seals fresh tokens without PIN and prioritizes them upon PIN unwrap", async () => {
  const initialSealed = await encryptPasscodeSessionEnvelope("482910", {
    access_token: "jwt-v1",
    refresh_token: "ref-expired-1",
    expires_at: 1800000000,
  });
  assert.ok(initialSealed?.envelope?.publicSealJwk);
  assert.ok(initialSealed?.envelope?.wrappedSealPrivateKey);

  // Later password/OTP login or TOKEN_REFRESHED has NO PIN or dekKey in memory
  const publicSealed = await sealSessionWithPublicKey(initialSealed.envelope, {
    access_token: "jwt-password-fresh",
    refresh_token: "ref-fresh-after-password",
    expires_at: 1800007200,
  });
  assert.ok(publicSealed?.sealedUpdate);
  assert.equal(JSON.stringify(publicSealed).includes("ref-fresh-after-password"), false);

  // Wrong PIN still fails unwrap
  await assert.rejects(() => unwrapPasscodeSessionEnvelope("999999", publicSealed));

  // Correct PIN recovers the fresh sealedUpdate session FIRST and retains old as fallback
  const unwrapped = await unwrapPasscodeSessionEnvelope("482910", publicSealed);
  assert.equal(unwrapped.session.refresh_token, "ref-fresh-after-password");
  assert.equal(unwrapped.session.access_token, "jwt-password-fresh");
  assert.deepEqual(
    unwrapped.candidates.map((c) => c.refresh_token),
    ["ref-fresh-after-password", "ref-expired-1"]
  );
  assert.equal(unwrapped.needsUpgrade, true);
});

test("sealSessionForTerminalEnvelope bridges legacy accounts lacking publicSealJwk until next PIN unlock", async () => {
  const hash = await hashPasscode("482910");
  const legacyEnvelopeWithoutPublicKey = {
    version: 1,
    kekSalt: "00112233445566778899aabbccddeeff",
    iterations: 210000,
  };

  const bridged = await sealSessionForTerminalEnvelope({
    userId: "user-legacy-1",
    passcodeHash: hash,
    existingEnvelope: legacyEnvelopeWithoutPublicKey,
    session: {
      access_token: "jwt-bridged",
      refresh_token: "ref-bridged-123",
      expires_at: 1800009000,
    },
  });

  assert.ok(bridged?.pendingUpdate);
  assert.equal(JSON.stringify(bridged).includes("ref-bridged-123"), false);

  const unwrapped = await unwrapPasscodeSessionEnvelope("482910", {
    version: 1,
    pendingUpdate: bridged.pendingUpdate,
  }, {
    userId: "user-legacy-1",
    passcodeHash: hash,
  });
  assert.equal(unwrapped?.session?.refresh_token, "ref-bridged-123");
  assert.equal(unwrapped?.needsUpgrade, true);
});
