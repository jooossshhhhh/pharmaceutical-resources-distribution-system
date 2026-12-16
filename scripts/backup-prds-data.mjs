#!/usr/bin/env node
/**
 * PRDS Naga — Local HTTPS Data-Only Backup Script
 *
 * Exports all operational PRDS tables over HTTPS (port 443, PostgREST) with
 * full pagination (>1,000 rows), saving:
 *   1. Per-table JSON files (<table>.json)
 *   2. Ready-to-run restore_data.sql (safe for Supabase SQL Editor)
 *   3. manifest.json (timestamp, row counts, SHA-256 checksums)
 *
 * Output directory (git-ignored): d:\prds\backups\YYYY-MM-DD_HHmm_<env>\
 *
 * Auth (read from d:\prds\.env.backup, git-ignored):
 *   - Option A (recommended): SUPABASE_SERVICE_ROLE_KEY=...
 *   - Option B (PHARMA_II login): PRDS_BACKUP_EMAIL=... & PRDS_BACKUP_PASSWORD=...
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const isStaging = args.includes("--staging");
const envLabel = isStaging ? "staging" : "production";

const TABLES_IN_FK_ORDER = [
  "facilities",
  "medicines",
  "profiles",
  "facility_medicine_thresholds",
  "inventory",
  "patients",
  "other_programs",
  "program_medicines",
  "medicine_requests",
  "medicine_request_items",
  "medicine_request_fulfillments",
  "medicine_dispensing",
  "stock_returns",
  "stock_deficit_audits",
  "historical_dispensing_baselines",
  "forecasting",
  "notifications",
  "activity_logs",
  "deleted_items_log",
];

// Non-generated columns for medicine_dispensing (omits generated total_cost_at_dispense)
const MEDICINE_DISPENSING_INSERT_COLS = [
  "id",
  "facility_id",
  "medicine_id",
  "inventory_id",
  "quantity",
  "dispensing_type",
  "dispensed_by",
  "patient_id",
  "dispense_date",
  "dispensing_transaction_id",
  "voided_by",
  "voided_at",
  "void_reason",
  "prescribed_by",
  "needed_quantity",
  "follow_up_action",
  "follow_up_date",
  "referred_facility_id",
  "is_manual_record",
  "manual_dispensed_by",
  "record_type",
  "unit_cost_at_dispense",
  "updated_at",
];

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const map = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

function getLocalStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function dollarQuote(str) {
  let tag = "prds_json";
  let i = 0;
  while (str.includes(`$${tag}$`)) {
    i += 1;
    tag = `prds_json_${i}`;
  }
  return `$${tag}$${str}$${tag}$`;
}

function sha256(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

async function signInForBackupToken({ supabaseUrl, anonKey, email, password }) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.access_token) {
    throw new Error(
      `Admin sign-in failed (${res.status}): ${payload?.error_description || payload?.msg || "Invalid credentials"}`
    );
  }
  return payload.access_token;
}

async function fetchAllTableRows({ supabaseUrl, apiKey, bearerToken, table }) {
  const pageSize = 1000;
  const rows = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const res = await fetch(`${supabaseUrl}/rest/v1/${table}?select=*`, {
      method: "GET",
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${bearerToken}`,
        Accept: "application/json",
        Range: `${from}-${to}`,
        "Range-Unit": "items",
      },
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Failed to fetch ${table} (HTTP ${res.status}): ${errText}`);
    }

    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) {
      break;
    }

    rows.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return rows;
}

function buildRestoreSql(tableDataMap) {
  const out = [];
  out.push("-- ============================================================================");
  out.push(`-- PRDS Naga — Data-Only Restore SQL (${envLabel.toUpperCase()})`);
  out.push(`-- Generated: ${new Date().toISOString()}`);
  out.push("-- Safe to run in Supabase Studio -> SQL Editor (uses ON CONFLICT DO NOTHING)");
  out.push("-- ============================================================================\n");
  out.push("BEGIN;\n");

  for (const tbl of TABLES_IN_FK_ORDER) {
    out.push(`ALTER TABLE public.${tbl} DISABLE TRIGGER USER;`);
  }
  out.push("");

  for (const tbl of TABLES_IN_FK_ORDER) {
    const rows = tableDataMap.get(tbl) || [];
    if (rows.length === 0) continue;
    const jsonStr = JSON.stringify(rows);
    out.push(`-- ${tbl} (${rows.length} rows)`);
    if (tbl === "medicine_dispensing") {
      const cols = MEDICINE_DISPENSING_INSERT_COLS.join(", ");
      out.push(
        `INSERT INTO public.medicine_dispensing (${cols})\nSELECT ${cols} FROM jsonb_populate_recordset(NULL::public.medicine_dispensing, ${dollarQuote(jsonStr)}::jsonb)\nON CONFLICT DO NOTHING;\n`
      );
    } else {
      out.push(
        `INSERT INTO public.${tbl}\nSELECT * FROM jsonb_populate_recordset(NULL::public.${tbl}, ${dollarQuote(jsonStr)}::jsonb)\nON CONFLICT DO NOTHING;\n`
      );
    }
  }

  for (const tbl of TABLES_IN_FK_ORDER) {
    out.push(`ALTER TABLE public.${tbl} ENABLE TRIGGER USER;`);
  }
  out.push("\nCOMMIT;\n");
  return out.join("\n");
}

async function main() {
  const appEnvPath = path.join(
    ROOT_DIR,
    "prds-desktop",
    isStaging ? ".env.staging" : ".env"
  );
  const backupEnvPath = path.join(ROOT_DIR, ".env.backup");

  const appEnv = parseEnvFile(appEnvPath);
  const backupEnv = parseEnvFile(backupEnvPath);

  const supabaseUrl = (
    process.env.PRDS_BACKUP_SUPABASE_URL ||
    appEnv.VITE_SUPABASE_URL ||
    ""
  ).replace(/\/+$/, "");
  const anonKey =
    process.env.PRDS_BACKUP_ANON_KEY || appEnv.VITE_SUPABASE_ANON_KEY || "";

  if (!supabaseUrl || !anonKey) {
    console.error(`Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in ${appEnvPath}`);
    process.exit(1);
  }

  const serviceRoleKey = isStaging
    ? process.env.SUPABASE_STAGING_SERVICE_ROLE_KEY ||
      backupEnv.SUPABASE_STAGING_SERVICE_ROLE_KEY ||
      ""
    : process.env.SUPABASE_SERVICE_ROLE_KEY ||
      backupEnv.SUPABASE_SERVICE_ROLE_KEY ||
      "";

  const backupEmail =
    process.env.PRDS_BACKUP_EMAIL || backupEnv.PRDS_BACKUP_EMAIL || "";
  const backupPassword =
    process.env.PRDS_BACKUP_PASSWORD || backupEnv.PRDS_BACKUP_PASSWORD || "";

  let apiKey = anonKey;
  let bearerToken = "";
  let authMode = "";

  if (serviceRoleKey) {
    apiKey = serviceRoleKey;
    bearerToken = serviceRoleKey;
    authMode = "service_role";
  } else if (backupEmail && backupPassword) {
    console.log(`Signing in as ${backupEmail} (${envLabel})...`);
    bearerToken = await signInForBackupToken({
      supabaseUrl,
      anonKey,
      email: backupEmail,
      password: backupPassword,
    });
    authMode = "pharma_ii_auth";
  } else {
    console.error(
      [
        "Missing backup credentials!",
        `Create ${backupEnvPath} (copy from .env.backup.example) with either:`,
        "  1) SUPABASE_SERVICE_ROLE_KEY=<your-secret-key>  (recommended — captures 100% of rows)",
        "  OR",
        "  2) PRDS_BACKUP_EMAIL=<pharma_ii_email> and PRDS_BACKUP_PASSWORD=<password>",
      ].join("\n")
    );
    process.exit(1);
  }

  const stamp = getLocalStamp();
  const outDir = path.join(ROOT_DIR, "backups", `${stamp}_${envLabel}`);
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`\nStarting PRDS ${envLabel.toUpperCase()} backup via HTTPS (${authMode})...`);
  console.log(`Target folder: ${outDir}\n`);

  const tableDataMap = new Map();
  const manifestTables = {};
  let totalRows = 0;

  for (const table of TABLES_IN_FK_ORDER) {
    process.stdout.write(`  Exporting ${table.padEnd(32)} ... `);
    const rows = await fetchAllTableRows({
      supabaseUrl,
      apiKey,
      bearerToken,
      table,
    });
    tableDataMap.set(table, rows);
    totalRows += rows.length;

    const jsonContent = JSON.stringify(rows, null, 2);
    const jsonFile = `${table}.json`;
    fs.writeFileSync(path.join(outDir, jsonFile), jsonContent, "utf8");

    manifestTables[table] = {
      rows: rows.length,
      file: jsonFile,
      bytes: Buffer.byteLength(jsonContent, "utf8"),
      sha256: sha256(jsonContent),
    };
    console.log(`${rows.length} rows`);
  }

  const restoreSql = buildRestoreSql(tableDataMap);
  fs.writeFileSync(path.join(outDir, "restore_data.sql"), restoreSql, "utf8");

  const manifest = {
    system: "PRDS Naga",
    environment: envLabel,
    supabaseUrl,
    authMode,
    createdAtUtc: new Date().toISOString(),
    totalTables: TABLES_IN_FK_ORDER.length,
    totalRows,
    restoreSqlSha256: sha256(restoreSql),
    tables: manifestTables,
  };
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );

  console.log(`\nBackup complete! ${totalRows} total rows saved to:\n  ${outDir}`);
  console.log(`  - Per-table JSON files (${TABLES_IN_FK_ORDER.length} tables)`);
  console.log("  - restore_data.sql (ready for Supabase SQL Editor)");
  console.log("  - manifest.json (row counts + SHA-256 checksums)");
}

main().catch((err) => {
  console.error("\nBackup failed:", err?.message || err);
  process.exit(1);
});

