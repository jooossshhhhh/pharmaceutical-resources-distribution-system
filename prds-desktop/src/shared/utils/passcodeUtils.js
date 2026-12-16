export const PASSCODE_LENGTH = 6;

export const is6DigitNumeric = (value) => {
  return /^\d{6}$/.test((value || "").trim());
};

export const isRepetitivePasscode = (value) => {
  return /^(.)\1{5}$/.test((value || "").trim());
};

export const validatePasscodeInputs = (passcode, confirmPasscode) => {
  const clean = (passcode || "").trim();
  if (!clean || !is6DigitNumeric(clean)) {
    return "Passcode must be exactly 6 numeric digits.";
  }
  if (confirmPasscode !== undefined && clean !== (confirmPasscode || "").trim()) {
    return "The confirmed passcode does not match.";
  }
  if (isRepetitivePasscode(clean)) {
    return "Please choose a more secure passcode (avoid repeating numbers like 111111).";
  }
  return "";
};

export const detectIdentifierType = (identifier) => {
  const clean = (identifier || "").trim();
  if (!clean) return "empty";
  if (clean.includes("@")) return "email";
  return "phone";
};

export const getPasscodeStatusLabel = (hasPasscode) => {
  return hasPasscode ? "Active" : "Not configured";
};

const PBKDF2_ITERATIONS = 210000;
const ENVELOPE_PBKDF2_ITERATIONS = 210000;

const unlockedPasscodeRuntimeVault = new Map();

export const setUnlockedPasscodeRuntime = (userId, { dekKey = null, session = null } = {}) => {
  if (!userId) return;
  const existing = unlockedPasscodeRuntimeVault.get(userId) || {};
  unlockedPasscodeRuntimeVault.set(userId, {
    dekKey: dekKey || existing.dekKey || null,
    session: session || existing.session || null,
  });
};

export const getUnlockedPasscodeRuntime = (userId) => {
  if (!userId) return null;
  return unlockedPasscodeRuntimeVault.get(userId) || null;
};

export const clearUnlockedPasscodeRuntime = (userId = null) => {
  if (!userId) {
    unlockedPasscodeRuntimeVault.clear();
    return;
  }
  unlockedPasscodeRuntimeVault.delete(userId);
};

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64Str) {
  const binary = atob(base64Str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomHexBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return {
    bytes,
    hex: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
  };
}

async function derivePasscodeKek(passcode, saltHex, iterations, usages) {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(passcode || "").trim()),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode(`prds-dek-v1:${saltHex}`),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

async function attachSealKeypairWithDek(dekKey, envelope) {
  if (
    !dekKey ||
    !envelope ||
    typeof crypto === "undefined" ||
    !crypto.subtle ||
    typeof crypto.subtle.generateKey !== "function"
  ) {
    return envelope;
  }

  try {
    const sealPair = await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
    const publicSealJwk = await crypto.subtle.exportKey("jwk", sealPair.publicKey);
    const privateSealJwk = await crypto.subtle.exportKey("jwk", sealPair.privateKey);
    const { bytes: sealPrivIv } = randomHexBytes(12);
    const wrappedPrivBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: sealPrivIv },
      dekKey,
      new TextEncoder().encode(JSON.stringify(privateSealJwk))
    );

    return {
      ...envelope,
      publicSealJwk,
      sealPrivIv: bytesToBase64(sealPrivIv),
      wrappedSealPrivateKey: bytesToBase64(new Uint8Array(wrappedPrivBuf)),
    };
  } catch (err) {
    console.warn("Unable to attach ECDH passcode seal keypair:", err);
    return envelope;
  }
}

async function deriveEcdhAesKey(otherPublicJwk, ownPrivateKey, usages) {
  const otherPublicKey = await crypto.subtle.importKey(
    "jwk",
    otherPublicJwk,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: otherPublicKey },
    ownPrivateKey,
    256
  );
  const digest = await crypto.subtle.digest("SHA-256", sharedBits);
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

async function deriveLegacyPendingKey(userId, passcodeHash, saltHex, usages) {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`prds-pending-pin-v1:${userId}:${passcodeHash}`),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: encoder.encode(`prds-pending-salt:${saltHex}`),
      iterations: 10000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

export async function encryptPasscodeSessionEnvelope(passcode, session) {
  const cleanPasscode = String(passcode || "").trim();
  if (
    !cleanPasscode ||
    !session?.refresh_token ||
    typeof crypto === "undefined" ||
    !crypto.subtle
  ) {
    return null;
  }

  const encoder = new TextEncoder();
  const { bytes: rawDek } = randomHexBytes(32);
  const { hex: kekSalt } = randomHexBytes(16);
  const { bytes: wrapIv } = randomHexBytes(12);
  const { bytes: dataIv } = randomHexBytes(12);

  try {
    const kek = await derivePasscodeKek(
      cleanPasscode,
      kekSalt,
      ENVELOPE_PBKDF2_ITERATIONS,
      ["encrypt"]
    );
    const wrappedDekBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: wrapIv },
      kek,
      rawDek
    );
    const dekKey = await crypto.subtle.importKey(
      "raw",
      rawDek,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const payload = JSON.stringify({
      refresh_token: session.refresh_token || "",
      access_token: session.access_token || "",
      expires_at: session.expires_at ?? null,
    });
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: dataIv },
      dekKey,
      encoder.encode(payload)
    );

    const baseEnvelope = {
      version: 1,
      kekSalt,
      iterations: ENVELOPE_PBKDF2_ITERATIONS,
      wrapIv: bytesToBase64(wrapIv),
      wrappedDek: bytesToBase64(new Uint8Array(wrappedDekBuf)),
      dataIv: bytesToBase64(dataIv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    };
    const envelope = await attachSealKeypairWithDek(dekKey, baseEnvelope);

    return {
      dekKey,
      envelope,
    };
  } finally {
    rawDek.fill(0);
  }
}

export async function unwrapPasscodeSessionEnvelope(
  passcode,
  envelope,
  { userId = "", passcodeHash = "" } = {}
) {
  const cleanPasscode = String(passcode || "").trim();
  if (
    !cleanPasscode ||
    !envelope ||
    envelope.version !== 1 ||
    typeof crypto === "undefined" ||
    !crypto.subtle
  ) {
    return null;
  }

  const hasDekWrap = Boolean(envelope.kekSalt && envelope.wrapIv && envelope.wrappedDek);
  let dekKey = null;
  let primarySession = null;
  let sealedUpdateSession = null;
  let pendingSession = null;
  let needsUpgrade = false;

  if (hasDekWrap) {
    const kek = await derivePasscodeKek(
      cleanPasscode,
      envelope.kekSalt,
      Number(envelope.iterations) || ENVELOPE_PBKDF2_ITERATIONS,
      ["decrypt"]
    );
    const rawDekBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.wrapIv) },
      kek,
      base64ToBytes(envelope.wrappedDek)
    );
    const rawDek = new Uint8Array(rawDekBuf);
    try {
      dekKey = await crypto.subtle.importKey(
        "raw",
        rawDek,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );

      if (envelope.dataIv && envelope.ciphertext) {
        const plainBuf = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: base64ToBytes(envelope.dataIv) },
          dekKey,
          base64ToBytes(envelope.ciphertext)
        );
        primarySession = JSON.parse(new TextDecoder().decode(plainBuf));
      }

      if (
        envelope.sealPrivIv &&
        envelope.wrappedSealPrivateKey &&
        envelope.sealedUpdate?.ephemeralPublicJwk &&
        envelope.sealedUpdate?.iv &&
        envelope.sealedUpdate?.ciphertext
      ) {
        try {
          const privPlainBuf = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: base64ToBytes(envelope.sealPrivIv) },
            dekKey,
            base64ToBytes(envelope.wrappedSealPrivateKey)
          );
          const privateSealJwk = JSON.parse(new TextDecoder().decode(privPlainBuf));
          const privateSealKey = await crypto.subtle.importKey(
            "jwk",
            privateSealJwk,
            { name: "ECDH", namedCurve: "P-256" },
            false,
            ["deriveBits"]
          );
          const sealAesKey = await deriveEcdhAesKey(
            envelope.sealedUpdate.ephemeralPublicJwk,
            privateSealKey,
            ["decrypt"]
          );
          const updatePlainBuf = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: base64ToBytes(envelope.sealedUpdate.iv) },
            sealAesKey,
            base64ToBytes(envelope.sealedUpdate.ciphertext)
          );
          sealedUpdateSession = JSON.parse(new TextDecoder().decode(updatePlainBuf));
        } catch (sealErr) {
          console.warn("Unable to decrypt ECDH sealed passcode update:", sealErr);
        }
      }

      if (!envelope.publicSealJwk || !envelope.wrappedSealPrivateKey || envelope.sealedUpdate) {
        needsUpgrade = true;
      }
    } finally {
      rawDek.fill(0);
    }
  } else if (!envelope.pendingUpdate) {
    return null;
  }

  if (
    userId &&
    passcodeHash &&
    envelope.pendingUpdate?.salt &&
    envelope.pendingUpdate?.iv &&
    envelope.pendingUpdate?.ciphertext
  ) {
    needsUpgrade = true;
    try {
      const pendingKey = await deriveLegacyPendingKey(
        userId,
        passcodeHash,
        envelope.pendingUpdate.salt,
        ["decrypt"]
      );
      const pendingPlainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: base64ToBytes(envelope.pendingUpdate.iv) },
        pendingKey,
        base64ToBytes(envelope.pendingUpdate.ciphertext)
      );
      pendingSession = JSON.parse(new TextDecoder().decode(pendingPlainBuf));
    } catch (pendingErr) {
      console.warn("Unable to decrypt pending passcode session update:", pendingErr);
    }
  }

  if (!dekKey && !pendingSession) {
    return null;
  }

  // Order candidates newest-first while deduplicating by refresh_token
  const rankedCandidates = [sealedUpdateSession, pendingSession, primarySession].filter(
    (s) => s && s.refresh_token
  );
  const seenRefresh = new Set();
  const candidates = [];
  for (const cand of rankedCandidates) {
    if (!seenRefresh.has(cand.refresh_token)) {
      seenRefresh.add(cand.refresh_token);
      candidates.push(cand);
    }
  }

  return {
    dekKey,
    session: candidates[0] || null,
    candidates,
    needsUpgrade,
  };
}

export async function reencryptSessionWithDek(dekKey, existingEnvelope, session) {
  if (
    !dekKey ||
    !existingEnvelope ||
    !session?.refresh_token ||
    typeof crypto === "undefined" ||
    !crypto.subtle
  ) {
    return null;
  }
  const { bytes: dataIv } = randomHexBytes(12);
  const payload = JSON.stringify({
    refresh_token: session.refresh_token || "",
    access_token: session.access_token || "",
    expires_at: session.expires_at ?? null,
  });
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: dataIv },
    dekKey,
    new TextEncoder().encode(payload)
  );
  const {
    sealedUpdate: _ignoredSealedUpdate,
    pendingUpdate: _ignoredPendingUpdate,
    ...cleanEnvelope
  } = existingEnvelope;
  let updatedEnvelope = {
    ...cleanEnvelope,
    dataIv: bytesToBase64(dataIv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  if (!updatedEnvelope.publicSealJwk || !updatedEnvelope.wrappedSealPrivateKey) {
    updatedEnvelope = await attachSealKeypairWithDek(dekKey, updatedEnvelope);
  }
  return updatedEnvelope;
}

export async function sealSessionWithPublicKey(existingEnvelope, session) {
  if (
    !existingEnvelope?.publicSealJwk ||
    !session?.refresh_token ||
    typeof crypto === "undefined" ||
    !crypto.subtle
  ) {
    return null;
  }

  const ephemeralPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const ephemeralPublicJwk = await crypto.subtle.exportKey("jwk", ephemeralPair.publicKey);
  const sealAesKey = await deriveEcdhAesKey(
    existingEnvelope.publicSealJwk,
    ephemeralPair.privateKey,
    ["encrypt"]
  );
  const { bytes: iv } = randomHexBytes(12);
  const sealedAt = Date.now();
  const payload = JSON.stringify({
    refresh_token: session.refresh_token || "",
    access_token: session.access_token || "",
    expires_at: session.expires_at ?? null,
    sealed_at: sealedAt,
  });
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    sealAesKey,
    new TextEncoder().encode(payload)
  );

  const { pendingUpdate: _ignoredPendingUpdate, ...cleanEnvelope } = existingEnvelope;
  return {
    ...cleanEnvelope,
    sealedUpdate: {
      ephemeralPublicJwk,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
      sealedAt,
    },
  };
}

export async function sealSessionForTerminalEnvelope({
  userId = "",
  passcodeHash = "",
  dekKey = null,
  existingEnvelope = null,
  session,
} = {}) {
  if (
    !session?.refresh_token ||
    typeof crypto === "undefined" ||
    !crypto.subtle
  ) {
    return existingEnvelope || null;
  }

  if (dekKey && existingEnvelope?.wrappedDek) {
    const direct = await reencryptSessionWithDek(dekKey, existingEnvelope, session).catch(() => null);
    if (direct) return direct;
  }

  if (existingEnvelope?.publicSealJwk) {
    const publicSealed = await sealSessionWithPublicKey(existingEnvelope, session).catch(() => null);
    if (publicSealed) return publicSealed;
  }

  if (userId && passcodeHash) {
    const { hex: salt } = randomHexBytes(16);
    const { bytes: iv } = randomHexBytes(12);
    const pendingKey = await deriveLegacyPendingKey(userId, passcodeHash, salt, ["encrypt"]);
    const sealedAt = Date.now();
    const payload = JSON.stringify({
      refresh_token: session.refresh_token || "",
      access_token: session.access_token || "",
      expires_at: session.expires_at ?? null,
      sealed_at: sealedAt,
    });
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      pendingKey,
      new TextEncoder().encode(payload)
    );
    return {
      ...(existingEnvelope && typeof existingEnvelope === "object" ? existingEnvelope : { version: 1 }),
      version: 1,
      pendingUpdate: {
        salt,
        iv: bytesToBase64(iv),
        ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
        sealedAt,
      },
    };
  }

  return existingEnvelope || null;
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeLegacySha256(cleanPasscode, rawSalt) {
  const text = `${rawSalt}:${cleanPasscode}`;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `${rawSalt}:${hashHex}`;
  }
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }
  return `${rawSalt}:${Math.abs(hash).toString(16)}`;
}

export const hashPasscode = async (passcode, salt = "") => {
  const clean = (passcode || "").trim();
  const isLegacySalt = Boolean(salt && !String(salt).startsWith("pbkdf2$"));
  if (isLegacySalt) {
    return computeLegacySha256(clean, salt);
  }

  let iterations = PBKDF2_ITERATIONS;
  let rawSalt = "";
  if (String(salt).startsWith("pbkdf2$")) {
    const segments = String(salt).split("$");
    iterations = Number(segments[1]) || PBKDF2_ITERATIONS;
    rawSalt = segments.slice(2).join("$");
  }

  if (!rawSalt) {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      rawSalt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    } else if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      rawSalt = crypto.randomUUID().replace(/-/g, "");
    } else {
      rawSalt = Math.random().toString(36).substring(2, 14);
    }
  }

  if (
    typeof crypto !== "undefined" &&
    crypto.subtle &&
    typeof crypto.subtle.importKey === "function" &&
    typeof crypto.subtle.deriveBits === "function"
  ) {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      encoder.encode(clean),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: encoder.encode(`prds-pin-v2:${rawSalt}`),
        iterations,
        hash: "SHA-256",
      },
      keyMaterial,
      256
    );
    const hashArray = Array.from(new Uint8Array(derivedBits));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `pbkdf2$${iterations}$${rawSalt}:${hashHex}`;
  }

  return computeLegacySha256(clean, rawSalt);
};

export const verifyPasscodeHash = async (passcode, storedHash) => {
  if (!passcode || !storedHash || typeof storedHash !== "string") {
    return false;
  }
  const colonIdx = storedHash.indexOf(":");
  if (colonIdx <= 0) {
    return false;
  }
  const saltPrefix = storedHash.slice(0, colonIdx);
  const computed = await hashPasscode(passcode, saltPrefix);
  return constantTimeEqual(computed, storedHash);
};

export const isDifferentFromCurrentPasscode = async (newPasscode, currentHash) => {
  if (!currentHash) {
    return true;
  }
  const isSame = await verifyPasscodeHash(newPasscode, currentHash);
  return !isSame;
};

export const validatePasscodeChange = async (newPasscode, confirmPasscode, currentHash) => {
  const baseError = validatePasscodeInputs(newPasscode, confirmPasscode);
  if (baseError) {
    return baseError;
  }
  if (currentHash) {
    const isDifferent = await isDifferentFromCurrentPasscode(newPasscode, currentHash);
    if (!isDifferent) {
      return "New passcode must be different from your current passcode.";
    }
  }
  return "";
};
