import * as fs from "fs";

export type SqlValue = string | number | boolean | null;
export type SqlRow = Record<string, SqlValue>;

export interface ParsedLegacyDatabase {
  sections: SqlRow[];
  employees: SqlRow[];
  plans: SqlRow[];
  services: SqlRow[];
  planServices: SqlRow[];
  accounts: SqlRow[];
  subscriptions: SqlRow[];
  freezes: SqlRow[];
  subscriptionServices: SqlRow[];
  serviceLogins: SqlRow[];
  items: SqlRow[];
  payHeaders: SqlRow[];
  trialWatermarkCount: number;
  fileSizeBytes: number;
  parseTimeMs: number;
}

const TARGET_TABLES = new Set([
  "AllSect",
  "AllEmp",
  "AllMemmber",
  "AllServ",
  "AllMemServ",
  "AllAcc",
  "AllEshtrak",
  "AllEshtrakFrz",
  "AllEshtrakServ",
  "MemLoginServ",
  "Items",
  "PayHeader",
]);

/**
 * Fast, string-aware PostgreSQL INSERT parser tailored for legacy Gym_db.sql dumps.
 * Skips irrelevant giant tables (like MemLogin with 213k rows) so a 26 MB dump parses in ~150-300 ms.
 */
export function parseLegacySqlFile(filePath: string): ParsedLegacyDatabase {
  const startedAt = Date.now();
  const stat = fs.statSync(filePath);
  const content = fs.readFileSync(filePath, "utf8");

  const tables = {
    AllSect: [] as SqlRow[],
    AllEmp: [] as SqlRow[],
    AllMemmber: [] as SqlRow[],
    AllServ: [] as SqlRow[],
    AllMemServ: [] as SqlRow[],
    AllAcc: [] as SqlRow[],
    AllEshtrak: [] as SqlRow[],
    AllEshtrakFrz: [] as SqlRow[],
    AllEshtrakServ: [] as SqlRow[],
    MemLoginServ: [] as SqlRow[],
    Items: [] as SqlRow[],
    PayHeader: [] as SqlRow[],
  };
  type TargetTableName = keyof typeof tables;

  // Detect DBConvert trial watermark corruption (***TRIAL***)
  let trialWatermarkCount = 0;
  let trialIdx = content.indexOf("***TRIAL***");
  while (trialIdx !== -1 && trialWatermarkCount < 500) {
    trialWatermarkCount++;
    trialIdx = content.indexOf("***TRIAL***", trialIdx + 11);
  }

  const n = content.length;
  const marker = 'INSERT INTO "';
  let pos = 0;

  while (pos < n) {
    const idx = content.indexOf(marker, pos);
    if (idx === -1) break;

    const nameStart = idx + marker.length;
    const nameEnd = content.indexOf('"', nameStart);
    if (nameEnd === -1) break;

    const tableName = content.slice(nameStart, nameEnd);
    if (!TARGET_TABLES.has(tableName)) {
      pos = nameEnd + 1;
      continue;
    }

    const colOpen = content.indexOf("(", nameEnd + 1);
    const colClose = colOpen !== -1 ? content.indexOf(")", colOpen + 1) : -1;
    if (colOpen === -1 || colClose === -1) {
      pos = nameEnd + 1;
      continue;
    }

    const cols = content
      .slice(colOpen + 1, colClose)
      .split(",")
      .map((c) => c.trim().replace(/^"|"$/g, ""));

    const valuesIdx = content.indexOf("VALUES", colClose + 1);
    if (valuesIdx === -1) {
      pos = colClose + 1;
      continue;
    }

    let i = valuesIdx + 6;
    const out = tables[tableName as TargetTableName];

    // Parse tuples until unquoted ';'
    while (i < n) {
      while (i < n) {
        const ch = content.charCodeAt(i);
        // space, tab, CR, LF, comma
        if (ch === 32 || ch === 9 || ch === 13 || ch === 10 || ch === 44) {
          i++;
        } else {
          break;
        }
      }
      if (i >= n) break;
      if (content.charCodeAt(i) === 59 /* ; */) {
        i++;
        break;
      }
      if (content.charCodeAt(i) !== 40 /* ( */) {
        i++;
        continue;
      }

      i++; // skip '('
      const row: SqlRow = {};
      let colIdx = 0;

      while (i < n) {
        while (i < n) {
          const ch = content.charCodeAt(i);
          if (ch === 32 || ch === 9 || ch === 13 || ch === 10) i++;
          else break;
        }
        if (i >= n) break;

        let val: SqlValue;
        const ch = content.charCodeAt(i);

        if (ch === 39 /* ' */) {
          i++;
          let str = "";
          let chunkStart = i;
          while (i < n) {
            if (content.charCodeAt(i) === 39 /* ' */) {
              if (i + 1 < n && content.charCodeAt(i + 1) === 39) {
                str += content.slice(chunkStart, i) + "'";
                i += 2;
                chunkStart = i;
              } else {
                str += content.slice(chunkStart, i);
                i++;
                break;
              }
            } else {
              i++;
            }
          }
          val = str;
        } else {
          const tokStart = i;
          while (i < n) {
            const c = content.charCodeAt(i);
            if (c === 44 /* , */ || c === 41 /* ) */) break;
            i++;
          }
          const tok = content.slice(tokStart, i).trim();
          if (tok === "NULL" || tok === "null") {
            val = null;
          } else if (tok === "true" || tok === "TRUE") {
            val = true;
          } else if (tok === "false" || tok === "FALSE") {
            val = false;
          } else {
            const num = Number(tok);
            val = Number.isNaN(num) ? tok : num;
          }
        }

        const colName = cols[colIdx];
        if (colName !== undefined) {
          row[colName] = val;
        }
        colIdx++;

        while (i < n) {
          const c = content.charCodeAt(i);
          if (c === 32 || c === 9 || c === 13 || c === 10) i++;
          else break;
        }
        if (i < n && content.charCodeAt(i) === 44 /* , */) {
          i++;
        } else if (i < n && content.charCodeAt(i) === 41 /* ) */) {
          i++;
          break;
        }
      }

      if (colIdx > 0) {
        out.push(row);
      }
    }

    pos = i;
  }

  return {
    sections: tables.AllSect,
    employees: tables.AllEmp,
    plans: tables.AllMemmber,
    services: tables.AllServ,
    planServices: tables.AllMemServ,
    accounts: tables.AllAcc,
    subscriptions: tables.AllEshtrak,
    freezes: tables.AllEshtrakFrz,
    subscriptionServices: tables.AllEshtrakServ,
    serviceLogins: tables.MemLoginServ,
    items: tables.Items,
    payHeaders: tables.PayHeader,
    trialWatermarkCount,
    fileSizeBytes: stat.size,
    parseTimeMs: Date.now() - startedAt,
  };
}
