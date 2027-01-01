import type { SyncFile } from "@byearlybird/starling-db/wasm";

type FileStorage = Pick<DurableObjectStorage, "sql" | "kv">;

export type FileDetails = { sizeBytes: number; modifiedAtMs: number };

const DETAILS_KEY = "file";
/** Changing it would misread the files that are stored already. */
const CHUNK_BYTES = 16 * 1024;

export function createChunkTable(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS chunks (
      position INTEGER PRIMARY KEY,
      bytes BLOB NOT NULL
    ) STRICT;
  `);
}

/** `null` if the file was never written. */
export function readFileDetails({ kv }: FileStorage): FileDetails | null {
  return kv.get<FileDetails>(DETAILS_KEY) ?? null;
}

/**
 * The StarlingDB file of a Durable Object, kept as rows of `chunks`. Use it within one transaction,
 * so that a failure leaves no part of a write behind. Its details are saved only once it's closed.
 */
export function openDatabaseFile(storage: FileStorage): SyncFile {
  const { sql, kv } = storage;
  let sizeBytes = readFileDetails(storage)?.sizeBytes ?? 0;
  let isChanged = false;
  let lastChunk: { position: number; bytes: Uint8Array } | undefined;

  /**
   * Past the end of the file, a chunk is all zeros. Keeps the last one, as StarlingDB reads a file in
   * smaller pages, mostly in order. Changing the bytes it returns changes the kept ones too.
   */
  function readChunk(position: number): Uint8Array {
    if (lastChunk?.position === position) return lastChunk.bytes;
    const [chunk] = sql
      .exec<{ bytes: ArrayBuffer }>(
        "SELECT bytes FROM chunks WHERE position = ?",
        position,
      )
      .toArray();
    const bytes = chunk
      ? new Uint8Array(chunk.bytes)
      : new Uint8Array(CHUNK_BYTES);
    lastChunk = { position, bytes };
    return bytes;
  }

  return {
    read(buffer, { at }) {
      const byteCount = Math.max(0, Math.min(buffer.length, sizeBytes - at));
      for (const part of splitIntoChunks(at, byteCount)) {
        const chunk = readChunk(part.position);
        buffer.set(chunk.subarray(part.start, part.end), part.offset);
      }
      return byteCount;
    },

    write(bytes, { at }) {
      for (const part of splitIntoChunks(at, bytes.length)) {
        const chunk = readChunk(part.position);
        const partBytes = part.end - part.start;
        chunk.set(
          bytes.subarray(part.offset, part.offset + partBytes),
          part.start,
        );
        sql.exec(
          "REPLACE INTO chunks (position, bytes) VALUES (?, ?)",
          part.position,
          chunk,
        );
      }
      if (bytes.length > 0) {
        sizeBytes = Math.max(sizeBytes, at + bytes.length);
        isChanged = true;
      }
      return bytes.length;
    },

    getSize: () => sizeBytes,

    // The transaction saves everything at once.
    flush() {},

    close() {
      if (!isChanged) return;
      const details: FileDetails = { sizeBytes, modifiedAtMs: Date.now() };
      kv.put(DETAILS_KEY, details);
    },
  };
}

type ChunkPart = {
  position: number;
  /** Within the chunk. */
  start: number;
  end: number;
  /** Within the bytes being read or written. */
  offset: number;
};

function splitIntoChunks(at: number, byteCount: number): ChunkPart[] {
  const parts: ChunkPart[] = [];
  let offset = 0;
  while (offset < byteCount) {
    const start = (at + offset) % CHUNK_BYTES;
    const end = Math.min(CHUNK_BYTES, start + byteCount - offset);
    const position = Math.floor((at + offset) / CHUNK_BYTES);
    parts.push({ position, start, end, offset });
    offset += end - start;
  }
  return parts;
}
