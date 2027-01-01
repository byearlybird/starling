import { S3Client } from "bun";
import type { Database } from "bun:sqlite";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BackupSettings } from "./settings";

const DAILY = "17 4 * * *";

type BackupOptions = { db: Database; usersDir: string; bucket: S3Client };

/** Backs up now, so that a wrong setting shows in the logs at once, and then every day. */
export function startBackups({
  db,
  usersDir,
  settings,
}: {
  db: Database;
  usersDir: string;
  settings: BackupSettings;
}): void {
  const bucket = openBucket(settings);

  async function backUpAndLog(): Promise<void> {
    try {
      console.log(`Backed up to ${await backUp({ db, usersDir, bucket })}`);
    } catch (error) {
      // Starling still works without its backup, so this mustn't stop it.
      console.error("Backup failed", error);
    }
  }

  void backUpAndLog();
  Bun.cron(DAILY, backUpAndLog, { tz: "UTC" });
}

/** Returns the name of the file it adds to the bucket: a `.tar.gz` of what the data directory holds. */
export async function backUp({
  db,
  usersDir,
  bucket,
}: BackupOptions): Promise<string> {
  const workDir = mkdtempSync(path.join(tmpdir(), "starling-backup-"));
  try {
    const copyDir = path.join(workDir, "data");
    copyData(db, usersDir, copyDir);

    const fileName = `starling-${new Date().toISOString().replaceAll(":", "-")}.tar.gz`;
    const archivePath = path.join(workDir, fileName);
    await Bun.write(archivePath, archiveDirectory(copyDir));
    await bucket.write(fileName, Bun.file(archivePath));
    return fileName;
  } finally {
    rmSync(workDir, { recursive: true });
  }
}

/**
 * Synchronous, so no request is answered partway: the users match their databases, and no file is
 * copied while a sync writes to it.
 */
function copyData(db: Database, usersDir: string, copyDir: string): void {
  // There is no directory until someone syncs.
  if (existsSync(usersDir)) {
    cpSync(usersDir, path.join(copyDir, "users"), { recursive: true });
  } else {
    mkdirSync(copyDir);
  }
  // Includes what is still in the write-ahead log, which copying the file would miss.
  db.run("VACUUM INTO ?", [path.join(copyDir, "sync.sqlite")]);
}

/** Holds no file in memory, as Bun reads each from disk when it writes the archive. */
function archiveDirectory(directory: string): Bun.Archive {
  const filePaths = new Bun.Glob("**/*").scanSync({ cwd: directory });
  const files = Object.fromEntries(
    Array.from(filePaths, (filePath) => [
      filePath,
      Bun.file(path.join(directory, filePath)),
    ]),
  );
  return new Bun.Archive(files, { compress: "gzip" });
}

/** With the bucket in the host name, as Railway's need and the other services accept. */
function openBucket({ bucket, endpoint, ...options }: BackupSettings) {
  const url = new URL(endpoint);
  url.host = `${bucket}.${url.host}`;
  return new S3Client({
    ...options,
    endpoint: url.origin,
    virtualHostedStyle: true,
  });
}
