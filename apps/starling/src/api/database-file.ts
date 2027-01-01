import type { SyncFile } from "@byearlybird/starling-db/wasm";

/** Changing it would misread the files that are stored already. */
const CHUNK_BYTES = 16 * 1024;

/**
 * A StarlingDB database's file, kept as rows of `database_chunks`. Use it within one transaction, so
 * that a failure leaves no part of a write behind. `databases` has its size only once it's closed.
 */
export function openDatabaseFile(
  sql: SqlStorage,
  databaseId: number,
): SyncFile {
  let sizeBytes = sql
    .exec<{ sizeBytes: number }>(
      "SELECT size_bytes AS sizeBytes FROM databases WHERE id = ?",
      databaseId,
    )
    .one().sizeBytes;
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
        "SELECT bytes FROM database_chunks WHERE database_id = ? AND position = ?",
        databaseId,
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
          "REPLACE INTO database_chunks (database_id, position, bytes) VALUES (?, ?, ?)",
          databaseId,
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
      sql.exec(
        "UPDATE databases SET size_bytes = ?, modified_at_ms = ? WHERE id = ?",
        sizeBytes,
        Date.now(),
        databaseId,
      );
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
