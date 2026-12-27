// @vitest-environment happy-dom

import { expect, test } from "bun:test";
import { Component, StrictMode, Suspense, act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { defineDatabase } from "../worker";
import { createClient } from "../worker";
import { memoryWorker } from "../worker/memory";
import { createStarlingClient } from "../starling-client";
import { createHooks, createStarlingHooks } from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Note = { text: string; pinned?: boolean };

const Notes = defineDatabase<{ notes: Note }>()({
  queries: {
    texts: (tx) => tx.query("notes").map(({ values }) => values.text),
    all: (tx, filter: { pinned?: boolean } = {}) =>
      tx
        .query("notes", { orderBy: { text: "asc" } })
        .filter(
          ({ values }) =>
            filter.pinned === undefined || !!values.pinned === filter.pinned,
        ),
    fails: (): string => {
      throw new Error("no such thing");
    },
  },
  mutators: {
    add: (tx, id: string, text: string, pinned = false) =>
      tx.insert("notes", id, { text, pinned }),
    setText: (tx, id: string, text: string) => tx.update("notes", id, { text }),
  },
});
const Settings = defineDatabase<{ settings: { value: string } }>()({
  queries: { theme: (tx) => tx.get("settings", "theme")?.value ?? "light" },
  mutators: {
    setTheme: (tx, value: string) => tx.insert("settings", "theme", { value }),
  },
});
const databases = { notes: Notes, settings: Settings };

/** Sets up a separate client for each test, its hooks, and a record by file of each `open` the worker side was asked for. */
function setup({ keepMs = 10 }: { keepMs?: number } = {}) {
  const client = createClient(databases, {
    worker: () => memoryWorker(databases),
    device: "test",
    open: {
      notes: (file: string) => ({ file }),
      settings: () => ({ file: "settings" }),
    },
  });
  const opens: string[] = [];
  const handles = new Set<unknown>();
  const open = client.open;
  client.open = (database, ...arg) => {
    // Counts new handles only. A file that's already open gives the same handle without asking the worker.
    const db = open(database, ...arg);
    if (!handles.has(db)) opens.push(client.file(database, ...arg));
    handles.add(db);
    return db;
  };
  // Kept for less time than `settle` waits, so a test sees an unused database close.
  const hooks = createHooks(client, { keepMs });
  function NoteList({ file }: { file: string }) {
    const { data: texts } = hooks.useQuery(["notes", file], "texts");
    return (
      <p>{texts === undefined ? "loading" : texts.join(",") || "empty"}</p>
    );
  }
  return { client, opens, NoteList, ...hooks };
}

async function render(ui: ReactNode) {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(<StrictMode>{ui}</StrictMode>));
  return { container, root };
}

/** Shows the message of an error thrown below it. */
class Boundary extends Component<
  { children: ReactNode },
  { message?: string }
> {
  override state: { message?: string } = {};
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message ? (
      <p>failed: {this.state.message}</p>
    ) : (
      this.props.children
    );
  }
}

/** Runs `run` with React's report of a thrown error kept out of the test's output. */
async function quietly(run: () => Promise<void>) {
  const original = console.error;
  console.error = () => {};
  try {
    await run();
  } finally {
    console.error = original;
  }
}

/** Waits for messages to and from the worker side, and the renders they cause, to finish. */
async function settle() {
  for (let i = 0; i < 5; i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
}

test("a query shows what the database holds, and again after each change", async () => {
  const { client, NoteList } = setup();
  const { container } = await render(<NoteList file="list" />);
  await settle();
  expect(container.textContent).toBe("empty");
  await act(() => client.open("notes", "list").mutate.add("a", "Buy milk"));
  await settle();
  expect(container.textContent).toBe("Buy milk");
});

test("components that open one file share it, and it's opened once, StrictMode or not", async () => {
  const { client, opens, NoteList } = setup();
  const { container, root } = await render(
    <>
      <NoteList file="shared" />
      <NoteList file="shared" />
    </>,
  );
  await settle();
  expect(container.textContent).toBe("emptyempty");
  expect(opens).toEqual(["shared"]);
  await act(async () => root.unmount());
  await settle();
  // Closed once both unmounted, so opening it again asks the worker side again.
  client.open("notes", "shared");
  await settle();
  expect(opens).toEqual(["shared", "shared"]);
});

test("the client opens the database a component has open, and destroys its file", async () => {
  const { client, NoteList } = setup();
  const { container } = await render(<NoteList file="kept" />);
  await settle();
  const db = client.open("notes", "kept"); // The file the component has open, so the same database.
  await act(() => db.mutate.add("a", "One"));
  await settle();
  expect(container.textContent).toBe("One");
  await db.close();

  await client.open("notes", "kept").destroy();
  expect(await client.open("notes", "kept").query.texts()).toEqual([]); // Its file was deleted.
});

test("a query kept after its component unmounts isn't shown again once its file is destroyed", async () => {
  const { client, useQuery } = setup({ keepMs: 60_000 });
  const rendered: string[] = [];
  function Texts() {
    const { data } = useQuery(["notes", "signed-out"], "texts");
    const text = data === undefined ? "loading" : data.join() || "empty";
    rendered.push(text);
    return <p>{text}</p>;
  }
  const { container, root } = await render(<Texts />);
  await act(() => client.open("notes", "signed-out").mutate.add("a", "Old"));
  await settle();
  expect(container.textContent).toBe("Old");

  // As signing out does: the file goes first, then the component that shows it.
  await client.open("notes", "signed-out").destroy();
  await act(async () => root.unmount());

  rendered.length = 0;
  const { container: next } = await render(<Texts />);
  await settle();
  expect([...new Set(rendered)]).toEqual(["loading", "empty"]); // Never "Old", even for a frame.
  await act(() => client.open("notes", "signed-out").mutate.add("b", "New"));
  await settle();
  expect(next.textContent).toBe("New");
});

test("a query that fails gives its error, and no data", async () => {
  const { useQuery } = setup();
  function Fails() {
    const { status, data, error } = useQuery(["notes", "fails"], "fails");
    return (
      <p>{`${status}: ${data} ${error instanceof Error ? error.message : ""}`}</p>
    );
  }
  const { container } = await render(<Fails />);
  await settle();
  expect(container.textContent).toBe("error: undefined no such thing");
});

test("components that ask for one query share one load, and a later one shows it at once", async () => {
  const { client, useQuery } = setup();
  const db = client.open("notes", "shared-load");
  await db.mutate.add("a", "One");
  let loads = 0;
  const texts = db.query.texts;
  (db.query as { texts: typeof texts }).texts = () => (loads++, texts());
  const rendered: string[] = [];
  function Texts({ name }: { name: string }) {
    const { status } = useQuery(["notes", "shared-load"], "texts");
    rendered.push(`${name}: ${status}`);
    return null;
  }
  const { root } = await render(
    <>
      <Texts name="first" />
      <Texts name="second" />
    </>,
  );
  await settle();
  expect(loads).toBe(1);
  await act(async () =>
    root.render(
      <StrictMode>
        <Texts name="first" />
        <Texts name="second" />
        <Texts name="third" />
      </StrictMode>,
    ),
  );
  expect(rendered).not.toContain("third: pending");
  expect(loads).toBe(1);
});

test("useSuspenseQuery waits in the Suspense boundary, then always has data", async () => {
  const { client, useSuspenseQuery } = setup();
  const rendered: string[] = [];
  function Texts() {
    const { data } = useSuspenseQuery(["notes", "suspends"], "texts");
    rendered.push(data.join() || "empty");
    return <p>{data.join() || "empty"}</p>;
  }
  function Loading() {
    rendered.push("loading");
    return <p>loading</p>;
  }
  const { container } = await render(
    <Suspense fallback={<Loading />}>
      <Texts />
    </Suspense>,
  );
  await settle();
  expect(container.textContent).toBe("empty");
  await act(() => client.open("notes", "suspends").mutate.add("a", "One"));
  await settle();
  expect(container.textContent).toBe("One");
  // It waited first, and after that never went back to waiting.
  expect([...new Set(rendered)]).toEqual(["loading", "empty", "One"]);
});

test("useSuspenseQueries waits until every database has loaded", async () => {
  const { client, useSuspenseQueries } = setup();
  await client.open("notes", "one").mutate.add("a", "One");
  const rendered: string[] = [];
  function Counts() {
    const results = useSuspenseQueries("notes", ["one", "two"], "texts");
    const text = results.map(({ data }) => data.length).join();
    rendered.push(text);
    return <p>{text}</p>;
  }
  function Loading() {
    rendered.push("loading");
    return <p>loading</p>;
  }
  const { container } = await render(
    <Suspense fallback={<Loading />}>
      <Counts />
    </Suspense>,
  );
  await settle();
  expect(container.textContent).toBe("1,0");
  // It waited, then rendered once with both. Never with one of them missing.
  expect([...new Set(rendered)]).toEqual(["loading", "1,0"]);
});

test("useSuspenseQuery throws a failed load to the error boundary", async () => {
  const { useSuspenseQuery } = setup();
  function Fails() {
    return <p>{useSuspenseQuery(["notes", "suspends-fails"], "fails").data}</p>;
  }
  await quietly(async () => {
    const { container } = await render(
      <Boundary>
        <Suspense fallback={<p>loading</p>}>
          <Fails />
        </Suspense>
      </Boundary>,
    );
    await settle();
    expect(container.textContent).toBe("failed: no such thing");
  });
});

test("useSyncStatus, with no database, is the client's", async () => {
  const { useSyncStatus } = setup();
  function Status() {
    return <p>{useSyncStatus()}</p>;
  }
  const { container } = await render(<Status />);
  expect(container.textContent).toBe("synced");
});

test("a database with no opener argument is named by its name alone", async () => {
  const { useDatabase, useQuery } = setup();
  let settings!: ReturnType<typeof useDatabase<"settings">>;
  function Theme() {
    settings = useDatabase("settings");
    return <p>{useQuery("settings", "theme").data ?? "loading"}</p>;
  }
  const { container } = await render(<Theme />);
  await settle();
  expect(container.textContent).toBe("light");
  await act(() => settings.mutate.setTheme("dark"));
  await settle();
  expect(container.textContent).toBe("dark");
});

test("useDatabase can be called before the database is open, and is the same between renders", async () => {
  const { useDatabase, useQuery } = setup();
  const seen = new Set<unknown>();
  let early: Promise<void> | undefined;
  function Adds() {
    const db = useDatabase(["notes", "early"]);
    seen.add(db);
    early ??= db.mutate.add("a", "Early"); // While rendering, before any effect has opened it.
    return (
      <p>{useQuery(["notes", "early"], "texts").data?.join() ?? "loading"}</p>
    );
  }
  const { container } = await render(<Adds />);
  await act(() => early!);
  await settle();
  expect(container.textContent).toBe("Early");
  expect(seen.size).toBe(1);
});

test("a query loads again when its arguments change, and equal arguments don't reload it", async () => {
  const { client, useQuery } = setup();
  const db = client.open("notes", "filtered");
  await db.mutate.add("a", "Pinned", true);
  await db.mutate.add("b", "Loose");
  let loads = 0;
  const rendered: string[] = [];
  const all = db.query.all;
  (db.query as { all: typeof all }).all = (...args) => (loads++, all(...args));
  function Filtered({ pinned }: { pinned: boolean }) {
    // A new object each render, with the same contents.
    const { data: notes } = useQuery(["notes", "filtered"], "all", { pinned });
    const text = notes
      ? notes.map(({ values }) => values.text).join()
      : "loading";
    rendered.push(`${pinned}: ${text}`);
    return <p>{text}</p>;
  }
  const { container, root } = await render(<Filtered pinned />);
  await settle();
  expect(container.textContent).toBe("Pinned");
  const before = loads;
  // Rendered in StrictMode as before, or React would mount a new component.
  await act(async () =>
    root.render(<StrictMode>{<Filtered pinned />}</StrictMode>),
  );
  await settle();
  expect(loads).toBe(before);
  await act(async () =>
    root.render(<StrictMode>{<Filtered pinned={false} />}</StrictMode>),
  );
  await settle();
  expect(container.textContent).toBe("Loose");
  expect(rendered).toContain("false: loading");
  expect(rendered).not.toContain("false: Pinned"); // Never the old arguments' result.
});

test("a reload keeps the records that didn't change", async () => {
  const { client, useQuery } = setup();
  const db = client.open("notes", "kept-records");
  await db.mutate.add("a", "One");
  await db.mutate.add("b", "Two");
  const seen: unknown[][] = [];
  function Rows() {
    const { data: notes } = useQuery(["notes", "kept-records"], "all");
    if (notes && seen.at(-1) !== notes) seen.push(notes);
    return null;
  }
  await render(<Rows />);
  await settle();
  await act(() => db.mutate.setText("b", "Two!"));
  await settle();
  expect(seen.length).toBe(2);
  expect(seen[1]![0]).toBe(seen[0]![0]); // "One" is the same object as before.
  expect(seen[1]![1]).not.toBe(seen[0]![1]);
});

test("a query given something that isn't plain data says so", async () => {
  const { useQuery } = setup();
  function Wrong() {
    useQuery(["notes", "wrong"], "all", new Date() as never);
    return null;
  }
  await quietly(() =>
    expect(render(<Wrong />)).rejects.toThrow(
      expect.objectContaining({
        code: "invalid",
        message: expect.stringContaining('the query "all" was given a Date'),
      }),
    ),
  );
});

test("null opens nothing, and stays pending", async () => {
  const { opens, useQuery } = setup();
  function Maybe({ file }: { file?: string }) {
    const { status, data } = useQuery(file ? ["notes", file] : null, "texts");
    return <p>{status === "pending" ? "none" : data?.length}</p>;
  }
  const { container, root } = await render(<Maybe />);
  await settle();
  expect(container.textContent).toBe("none");
  expect(opens).toEqual([]);
  await act(async () =>
    root.render(<StrictMode>{<Maybe file="now" />}</StrictMode>),
  );
  await settle();
  expect(container.textContent).toBe("0");
});

test("useQueries runs one query per item, and closes a database that leaves the list", async () => {
  const { client, opens, useQueries } = setup();
  function Lists({ files }: { files: string[] }) {
    // In the order of `files`.
    const counts = useQueries("notes", files, "texts").map(
      ({ data }) => data?.length,
    );
    return <p>{counts.includes(undefined) ? "loading" : counts.join(",")}</p>;
  }
  const b = client.open("notes", "b");
  await act(() => b.mutate.add("x", "One"));
  await b.close();
  opens.length = 0;
  const { container, root } = await render(<Lists files={["a", "b"]} />);
  await settle();
  expect(container.textContent).toBe("0,1");
  await act(async () =>
    root.render(
      <StrictMode>
        <Lists files={["b", "c"]} />
      </StrictMode>,
    ),
  );
  await settle();
  expect(container.textContent).toBe("1,0");
  // "b" stayed open across the change; "a" was closed.
  expect(opens.filter((file) => file === "b").length).toBe(1);
  expect(opens).toContain("c");
  opens.length = 0;
  client.open("notes", "a");
  expect(opens).toEqual(["a"]); // A new handle, so "a" had closed.
});

test("useSyncStatus, given a database, is that database's", async () => {
  const { useSyncStatus } = setup();
  function Status() {
    return <p>{String(useSyncStatus(["notes", "local"]))}</p>;
  }
  const { container } = await render(<Status />);
  await settle();
  expect(container.textContent).toBe("undefined"); // It doesn't sync.
});

// Type tests. Each hook's arguments come from the database's opener, queries and mutators.
function _types() {
  const {
    useDatabase,
    useQueries,
    useQuery,
    useSuspenseQueries,
    useSuspenseQuery,
  } = setup();
  const texts: string[] | undefined = useQuery(["notes", "a"], "texts").data;
  const theme: string | undefined = useQuery("settings", "theme").data;
  const names: string[] | undefined = useQueries("notes", ["a"], "texts")[0]!
    .data;
  // @ts-expect-error the query's argument is a filter
  useQueries("notes", ["a"], "all", "pinned");
  const each: string[] = useSuspenseQueries("notes", ["a"], "texts")[0]!.data;
  const always: string[] = useSuspenseQuery(["notes", "a"], "texts").data;
  const result = useQuery(["notes", "a"], "texts");
  if (result.status === "success") result.data.join(); // Narrowed by `status`.
  // @ts-expect-error `data` may be undefined until `status` is checked
  result.data.join();
  // @ts-expect-error a suspended query needs a database
  useSuspenseQuery(null, "texts");
  void useDatabase(["notes", "a"]).mutate.add("a", "One");
  // @ts-expect-error the opener takes a file name
  useQuery("notes", "texts");
  // @ts-expect-error the opener takes a string
  useQuery(["notes", 1], "texts");
  // @ts-expect-error the opener takes no argument
  useQuery(["settings", "a"], "theme");
  // @ts-expect-error no database is called that
  useQuery(["other", "a"], "texts");
  // @ts-expect-error no query is called that
  useQuery(["notes", "a"], "titles");
  // @ts-expect-error a mutator isn't a query
  useQuery(["notes", "a"], "add");
  // @ts-expect-error the query's argument is a filter
  useQuery(["notes", "a"], "all", "pinned");
  // @ts-expect-error each entry is what the opener takes
  useQueries("notes", [["a"]], "texts");
  // @ts-expect-error `add` takes an ID and a text
  void useDatabase(["notes", "a"]).mutate.add("a");
  // @ts-expect-error the hook closes the database
  useDatabase(["notes", "a"]).close();
  return [texts, theme, names, each, always];
}
void _types;

test("the session's hooks show the files of whoever is signed in", async () => {
  const saved = new Map<string, string>();
  const starling = createStarlingClient(databases, {
    app: "test",
    worker: () => memoryWorker(databases),
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value),
      removeItem: (key) => void saved.delete(key),
    },
  });
  const { useDatabase, useQuery, useSession } = createStarlingHooks(starling);
  function App() {
    const session = useSession();
    const notes = useDatabase("notes");
    const { data: texts } = useQuery("notes", "texts");
    return (
      <button onClick={() => notes.mutate.add("1", `by ${session.kind}`)}>
        {session.kind}: {texts?.join(",")}
      </button>
    );
  }
  const { container } = await render(<App />);
  const button = container.querySelector("button")!;
  await act(async () => button.click());
  await settle();
  expect(container.textContent).toBe("signed-out: by signed-out");

  // As another tab's sign-in reaches this one. The token is null, so nothing syncs.
  const user = { id: "u1", email: "a@example.com", createdAtMs: 0 };
  saved.set("test:account", JSON.stringify({ user, token: null, fieldKey: "" }));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: "test:account" }));
  });
  await settle();
  expect(container.textContent).toBe("ended: ");

  await act(async () => button.click());
  await settle();
  expect(container.textContent).toBe("ended: by ended");
});
