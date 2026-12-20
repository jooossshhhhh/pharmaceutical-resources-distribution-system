import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// On Windows, PATH is often keyed as "Path" instead of "PATH"
const cargoBin = path.join(os.homedir(), ".cargo", "bin");
const env = { ...process.env };

const pathKey =
  Object.keys(env).find((k) => k.toLowerCase() === "path") || "Path";
const currentPath = env[pathKey] || "";

if (!currentPath.includes(cargoBin)) {
  const updatedPath = `${cargoBin}${path.delimiter}${currentPath}`;
  env[pathKey] = updatedPath;
  env.PATH = updatedPath;
  env.Path = updatedPath;
}

// Automatically load local Minisign update signing key if available
const keyPath = path.join(process.cwd(), "src-tauri", "prds-update.key");
if (!env.TAURI_SIGNING_PRIVATE_KEY && fs.existsSync(keyPath)) {
  try {
    const rawKey = fs.readFileSync(keyPath, "utf8").trim();
    if (rawKey) {
      env.TAURI_SIGNING_PRIVATE_KEY = rawKey;
      env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD =
        env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD || "prds-naga-update-key-2026";
    }
  } catch (err) {
    console.warn("Could not auto-read local update signing key:", err);
  }
}

const rawArgs = process.argv.slice(2);
const isStaging = rawArgs.includes("--staging");
const args = rawArgs.filter((a) => a !== "--staging");
const isBuild = args.includes("build");

if (isStaging) {
  args.push("--config", "src-tauri/tauri.staging.conf.json");
  console.log("Running PRDS Desktop in STAGING mode (.env.staging + prds-staging.db)");
}

const child = spawn(`npx tauri ${args.join(" ")}`, {
  stdio: "inherit",
  env,
  shell: true,
});

const handleSignal = () => {
  try {
    child.kill("SIGINT");
  } catch {
    // Child process may have already exited.
  }
  process.exit(0);
};

process.on("SIGINT", handleSignal);
process.on("SIGTERM", handleSignal);

child.on("exit", (code) => {
  // 0xc000013a (3221225786) is Windows STATUS_CONTROL_C_EXIT (Ctrl+C)
  if (code === 0xc000013a || code === 130) {
    process.exit(0);
  }

  if (code === 0 && isBuild) {
    try {
      generateLatestManifest();
    } catch (err) {
      console.warn("Notice: Manifest generation skipped:", err?.message || err);
    }
  }

  process.exit(code ?? 0);
});

/**
 * Generate latest.json manifest for GitHub Releases based on built signature
 */
function generateLatestManifest() {
  const tauriConfPath = path.join(process.cwd(), "src-tauri", "tauri.conf.json");
  if (!fs.existsSync(tauriConfPath)) return;

  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));
  const version = tauriConf.version || "1.0.0";

  const nsisDir = path.join(
    process.cwd(),
    "src-tauri",
    "target",
    "release",
    "bundle",
    "nsis"
  );
  if (!fs.existsSync(nsisDir)) return;

  const files = fs.readdirSync(nsisDir);
  const versionToken = `_${version}_`;
  const sigFile =
    files.find((f) => f.includes(versionToken) && f.endsWith("-setup.exe.sig")) ||
    files.find((f) => f.includes(versionToken) && f.endsWith(".sig")) ||
    files.find((f) => f.endsWith(".sig"));
  const exeFile =
    files.find((f) => f.includes(versionToken) && f.endsWith("-setup.exe")) ||
    files.find((f) => f.endsWith("-setup.exe") || f.endsWith(".exe"));

  if (sigFile && exeFile) {
    const signature = fs.readFileSync(path.join(nsisDir, sigFile), "utf8").trim();
    // GitHub Releases automatically replaces spaces with dots in uploaded asset URLs.
    const githubAssetName = exeFile.trim().replace(/\s+/g, ".");

    const manifest = {
      version,
      notes: [
        `What's New in PRDS Naga v${version}`,
        `• Notifications — Permanently fixed ghost Low/Critical Stock alerts when adding new stock batches.`,
        `• Registration — Added 6-digit Gmail OTP verification for Gmail + Password signups so mistyped or non-existent Gmail addresses are caught before account creation.`,
        `• Profile Settings — Verified Gmail + Password accounts now accurately display Verified & Linked with Update Gmail.`,
        `• Password Reset — Added pre-send Gmail & active-account validation, fixed recovery token double-verification, and added automatic desktop confirmation when password reset completes in the browser.`,
        `• Software Updates — Added automatic What's New update popup on the Login screen with Update Later and Download & Install options.`,
      ].join("\n"),
      pub_date: new Date().toISOString(),
      platforms: {
        "windows-x86_64": {
          signature,
          url: `https://github.com/jooossshhhhh/pharmaceutical-resources-distribution-system/releases/download/v${version}/${githubAssetName}`,
        },
      },
    };

    const manifestContent = JSON.stringify(manifest, null, 2);
    fs.writeFileSync(path.join(nsisDir, "latest.json"), manifestContent, "utf8");
    fs.writeFileSync(
      path.join(
        process.cwd(),
        "src-tauri",
        "target",
        "release",
        "bundle",
        "latest.json"
      ),
      manifestContent,
      "utf8"
    );
    console.log(`\n✔ Generated latest.json for version ${version} in bundle/nsis/`);
  }
}
