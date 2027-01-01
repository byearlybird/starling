import { checkFile } from "@byearlybird/starling-db/testing";
import { expect, test } from "bun:test";
import { openDatabaseFile } from "./database-file";
import { openTestDatabase } from "./test-database";

test("a file reads back what was written anywhere in it, also once reopened", () => {
  const { sql } = openTestDatabase();
  sql.exec(
    "INSERT INTO users VALUES ('ada', 'ada@example.com', '', '', '', 0)",
  );
  for (const id of [1, 2]) {
    sql.exec(
      "INSERT INTO databases VALUES (?, 'ada', ?, 0, 0)",
      id,
      `db-${id}`,
    );
  }

  const file = openDatabaseFile(sql, 1);
  // Spans several chunks, and leaves gaps.
  const expected = checkFile(file, { steps: 300, span: 50_000 });
  file.close();

  const reopened = openDatabaseFile(sql, 1);
  const bytes = new Uint8Array(reopened.getSize());
  reopened.read(bytes, { at: 0 });
  expect(Buffer.compare(bytes, expected)).toBe(0);
  expect(openDatabaseFile(sql, 2).getSize()).toBe(0);
});
