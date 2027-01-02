// @vitest-environment happy-dom

import { expect, test } from "bun:test";
import { Component, StrictMode, Suspense, act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { defineDatabase } from "../worker";
import { memoryWorker } from "../worker/memory";
import { SAVED_COPY_KEY, type SavedCopy } from "../saved-copy";
import { createStarlingClient } from "../starling-client";
import { createStarlingHooks } from "./index";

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
  },
});
const Settings = defineDatabase<{ settings: { value: string } }>()({
  queries: { theme: (tx) => tx.get("settings", "theme")?.value ?? "light" },
  mutators: {
    setTheme: (tx, value: string) => tx.insert("settings", "theme", { value }),
  },
});
const databases = { notes: Notes, settings: Settings };

function createStorage() {
  const saved = new Map<string, string>();
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

function setup({ keepMs = 10 }: { keepMs?: number } = {}) {
  const storage = createStorage();
  const starling = createStarlingClient(databases, {
    worker: () => memoryWorker(databases),
    storage,
    open: { notes: (name: string) => name, settings: () => "settings" },
  });
  const { client } = starling;
  // Kept for less time than `settle` waits, so a test sees an unused database close.
  const hooks = createStarlingHooks(starling, { keepMs });
  function NoteList({ file }: { file: string }) {
    const { data: texts } = hooks.useQuery(["notes", file], "texts");
    return (
      <p>{texts === undefined ? "loading" : texts.join(",") || "empty"}</p>
    );
  }
  return { client, storage, NoteList, ...hooks };
}

/** In StrictMode, as an app is. `rerender` keeps the components that `ui` has in common with the last. */
async function render(ui: ReactNode) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const rerender = (next: ReactNode) =>
    act(async () => root.render(<StrictMode>{next}</StrictMode>));
  await rerender(ui);
  return { container, root, rerender };
}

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

test("a database closes once the components that use it have unmounted", async () => {
  const { client, NoteList } = setup();
  const { root } = await render(
    <>
      <NoteList file="shared" />
      <NoteList file="shared" />
    </>,
  );
  await settle();
  const db = client.open("notes", "shared");
  await db.close();
  expect(db.closed).toBe(false); // The components still have it open.

  await act(async () => root.unmount());
  await settle();
  expect(db.closed).toBe(true);
});

test("a query kept after its component unmounts isn't shown again once its file is removed", async () => {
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
  await client.remove("notes", "signed-out");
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

test("a query loads again when its arguments change, and not when they stay equal", async () => {
  const { client, useQuery } = setup();
  const db = client.open("notes", "filtered");
  await db.mutate.add("a", "Pinned", true);
  await db.mutate.add("b", "Loose");
  const rendered: string[] = [];
  function Filtered({ pinned }: { pinned: boolean }) {
    // A new object each render, with the same contents.
    const { data: notes } = useQuery(["notes", "filtered"], "all", { pinned });
    const text = notes
      ? notes.map(({ values }) => values.text).join()
      : "loading";
    rendered.push(`${pinned}: ${text}`);
    return <p>{text}</p>;
  }
  const { container, rerender } = await render(<Filtered pinned />);
  await settle();
  expect(container.textContent).toBe("Pinned");
  rendered.length = 0;
  await rerender(<Filtered pinned />);
  await settle();
  expect(rendered).not.toContain("true: loading");
  await rerender(<Filtered pinned={false} />);
  await settle();
  expect(container.textContent).toBe("Loose");
  expect(rendered).toContain("false: loading");
  expect(rendered).not.toContain("false: Pinned"); // Never the old arguments' result.
});

test("a query of null stays pending until it's given a database", async () => {
  const { useQuery } = setup();
  function Maybe({ file }: { file?: string }) {
    const { status, data } = useQuery(file ? ["notes", file] : null, "texts");
    return <p>{status === "pending" ? "none" : data?.length}</p>;
  }
  const { container, rerender } = await render(<Maybe />);
  await settle();
  expect(container.textContent).toBe("none");
  await rerender(<Maybe file="now" />);
  await settle();
  expect(container.textContent).toBe("0");
});

test("useQueries gives one result per item, in the list's order", async () => {
  const { client, useQueries } = setup();
  function Lists({ files }: { files: string[] }) {
    const counts = useQueries("notes", files, "texts").map(
      ({ data }) => data?.length,
    );
    return <p>{counts.includes(undefined) ? "loading" : counts.join(",")}</p>;
  }
  await client.open("notes", "b").mutate.add("x", "One");
  const { container, rerender } = await render(<Lists files={["a", "b"]} />);
  await settle();
  expect(container.textContent).toBe("0,1");
  await rerender(<Lists files={["b", "c"]} />);
  await settle();
  expect(container.textContent).toBe("1,0");
});

test("the session's hooks show the files of whoever is signed in", async () => {
  const { storage, useDatabase, useQuery, useSession } = setup();
  function App() {
    const session = useSession();
    const notes = useDatabase(["notes", "mine"]);
    const { data: texts } = useQuery(["notes", "mine"], "texts");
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
  const copy: SavedCopy = {
    copyId: crypto.randomUUID(),
    account: { user, token: null, accountKey: "" },
    joiningCopyId: null,
  };
  storage.setItem(SAVED_COPY_KEY, JSON.stringify(copy));
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: SAVED_COPY_KEY }));
  });
  await settle();
  expect(container.textContent).toBe("ended: ");

  await act(async () => button.click());
  await settle();
  expect(container.textContent).toBe("ended: by ended");
});

// Type tests, never run. Each hook's arguments come from the database's opener, queries and mutators.
// It's named as a hook because the linter lets only hooks and components call hooks.
function useTypes() {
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
  // @ts-expect-error a mutator isn't a query
  useQuery(["notes", "a"], "add");
  // @ts-expect-error the query's argument is a filter
  useQuery(["notes", "a"], "all", "pinned");
  // @ts-expect-error each entry is what the opener takes
  useQueries("notes", [["a"]], "texts");
  // @ts-expect-error the hook closes the database
  useDatabase(["notes", "a"]).close();
  return [texts, theme, names, each, always];
}
void useTypes;
