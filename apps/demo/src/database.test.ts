import { Db, memoryFile } from "@starlingdb/core/node";
import { expect, test } from "bun:test";
import { databases } from "./database";

type Stored = {
  todos: { title: string; isDone: boolean; createdAtMs: number };
};
const { queries, mutators } = databases.todos;

const fieldKey = new Uint8Array(32).fill(1).toBase64();

test("a todo's title is stored encrypted, and read back as it was", () => {
  const db = new Db<Stored>(memoryFile());
  db.transaction((tx) => mutators.add(tx, "Call Grace", fieldKey));

  expect(JSON.stringify(db.query("todos"))).not.toContain("Grace");
  const [todo] = db.transaction((tx) => queries.all(tx, fieldKey));
  expect(todo?.values).toMatchObject({ title: "Call Grace", isDone: false });
});

test("a title moved from another todo, or never encrypted, is refused", () => {
  const db = new Db<Stored>(memoryFile());
  db.transaction((tx) => mutators.add(tx, "Call Grace", fieldKey));
  const [todo] = db.query("todos");
  if (!todo) throw new Error("expected a todo");

  db.insert("todos", "other", todo.values);
  expect(() => db.transaction((tx) => queries.all(tx, fieldKey))).toThrow();
  db.update("todos", "other", { title: "written by the server" });
  expect(() => db.transaction((tx) => queries.all(tx, fieldKey))).toThrow();
});
