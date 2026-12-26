import { expect, test } from "bun:test";
import { atom } from "nanostores";
import { renderToStaticMarkup } from "react-dom/server";
import { createRouter, pending, redirect } from "./index";

// Without a DOM, the router starts at `/` and keeps no history.

type Session = "loading" | "signed-in" | "signed-out";

const fallbacks = {
  notFound: () => <p>not found</p>,
  error: ({ error }: { error: unknown }) => <p>{String(error)}</p>,
  pending: () => <p>pending</p>,
};

function createTeamsApp() {
  const calls: string[] = [];
  const signals: Record<string, AbortSignal> = {};
  const slow = Promise.withResolvers<void>();
  const $session = atom<Session>("signed-in");

  const router = createRouter({
    ...fallbacks,
    context: $session,
    routes: (route) => [
      route("/sign-in", { component: () => <p>sign in</p> }),
      route("", {
        guard: ({ context }) => {
          if (context === "loading") return pending();
          if (context === "signed-out") return redirect("/sign-in");
        },
        component: ({ children }) => <main>{children}</main>,
        children: (route) => [
          route("/", { component: () => <p>home</p> }),
          route("/teams/:teamId", {
            loader: async ({ params }) => {
              calls.push(`team ${params.teamId}`);
              return { title: `Team ${params.teamId}` };
            },
            component: ({ data, children }) => (
              <section title={data.title}>{children}</section>
            ),
            children: (route) => [
              route("/", { component: () => <p>overview</p> }),
              route("/members/:id", {
                search: (raw) => ({
                  tab: raw.tab === "logs" ? ("logs" as const) : ("info" as const),
                }),
                loader: async ({ params, search, signal }) => {
                  calls.push(`member ${params.teamId} ${params.id} ${search.tab}`);
                  signals[params.id] = signal;
                  if (params.id === "slow") await slow.promise;
                  if (params.id === "bad") throw new Error("boom");
                  return params.id.toUpperCase();
                },
                component: ({ data, search }) => (
                  <p>
                    {data} {search.tab}
                  </p>
                ),
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const stop = router.$view.listen(() => {});
  return {
    router,
    $session,
    calls,
    signals,
    slow,
    stop,
    html: () => renderToStaticMarkup(<router.Routes />),
  };
}

const MEMBER = "/teams/:teamId/members/:id";

test("builds links from paths", () => {
  const { router, stop } = createTeamsApp();
  expect(router.href("/")).toBe("/");
  expect(router.href("/teams/:teamId", { teamId: 1 })).toBe("/teams/1");
  expect(router.href(MEMBER, { teamId: "1", id: "a b" }, { tab: "logs" })).toBe(
    "/teams/1/members/a%20b?tab=logs",
  );
  expect(
    router.href(MEMBER, { teamId: "1", id: "a" }, { tab: undefined }),
  ).toBe("/teams/1/members/a");
  stop();
});

test("nests a page in its layouts, each with its own data", async () => {
  const { router, html, stop } = createTeamsApp();
  expect(html()).toBe("<main><p>home</p></main>");
  router.push(MEMBER, { teamId: 1, id: "a" }, { tab: "logs" });
  await Bun.sleep(0);
  expect(html()).toBe(
    '<main><section title="Team 1"><p>A logs</p></section></main>',
  );
  router.push("/teams/:teamId", { teamId: 1 });
  expect(html()).toBe(
    '<main><section title="Team 1"><p>overview</p></section></main>',
  );
  stop();
});

test("gives a layout the params of the page inside it", () => {
  const router = createRouter({
    ...fallbacks,
    routes: (route) => [
      route("", {
        component: ({ params }: { params: { id?: string } }) => (
          <p>{params.id ?? "none"}</p>
        ),
        children: (route) => [route("/", {}), route("/users/:id", {})],
      }),
    ],
  });
  const stop = router.$view.listen(() => {});
  const html = () => renderToStaticMarkup(<router.Routes />);

  expect(html()).toBe("<p>none</p>");
  router.push("/users/:id", { id: "a" });
  expect(html()).toBe("<p>a</p>");
  stop();
});

test("runs only the loaders whose params or search changed", async () => {
  const { router, calls, $session, stop } = createTeamsApp();
  const push = async (
    params: { teamId: string; id: string },
    tab?: "info" | "logs",
  ) => {
    router.push(MEMBER, params, { tab });
    await Bun.sleep(0);
    return calls.splice(0);
  };
  expect(await push({ teamId: "1", id: "a" })).toEqual([
    "team 1",
    "member 1 a info",
  ]);
  expect(await push({ teamId: "1", id: "b" })).toEqual(["member 1 b info"]);
  expect(await push({ teamId: "1", id: "b" }, "logs")).toEqual([
    "member 1 b logs",
  ]);
  expect(await push({ teamId: "2", id: "b" }, "logs")).toEqual([
    "team 2",
    "member 2 b logs",
  ]);

  router.refresh();
  await Bun.sleep(0);
  expect(calls.splice(0)).toEqual(["team 2", "member 2 b logs"]);

  $session.set("signed-out");
  await Bun.sleep(0);
  $session.set("signed-in");
  expect(calls).toEqual([]);
  stop();
});

test("keeps the page up while the next loads, and drops what it no longer needs", async () => {
  const { router, html, calls, signals, slow, stop } = createTeamsApp();
  router.push(MEMBER, { teamId: 1, id: "slow" });
  expect(html()).toBe("<main><p>home</p></main>");
  expect(router.$view.get()).toMatchObject({ kind: "ready", isLoading: true });

  router.push(MEMBER, { teamId: 1, id: "b" });
  expect(signals.slow!.aborted).toBe(true);
  // The team was still loading too, but both pages need it.
  expect(calls).toEqual(["team 1", "member 1 slow info", "member 1 b info"]);
  await Bun.sleep(0);
  slow.resolve();
  await Bun.sleep(0);
  expect(html()).toContain("B info");
  expect(router.$view.get()).toMatchObject({ isLoading: false });
  stop();
});

test("guards pages, and loads nothing until they pass", async () => {
  const { router, html, $session, calls, stop } = createTeamsApp();
  $session.set("loading");
  router.push(MEMBER, { teamId: 1, id: "a" });
  await Bun.sleep(0);
  expect(html()).toBe("<p>pending</p>");

  $session.set("signed-out");
  expect(html()).toBe("<p>pending</p>");
  await Bun.sleep(0);
  expect(html()).toBe("<p>sign in</p>");
  expect(calls).toEqual([]);
  stop();
});

test("shows a loader's error until the next page", async () => {
  const { router, html, stop } = createTeamsApp();
  router.push(MEMBER, { teamId: 1, id: "bad" });
  await Bun.sleep(0);
  expect(html()).toBe("<p>Error: boom</p>");
  router.push("/");
  expect(html()).toBe("<main><p>home</p></main>");
  stop();
});

test("keeps the page up when refreshing it fails", async () => {
  let reply = () => Promise.resolve("first");
  const router = createRouter({
    ...fallbacks,
    routes: (route) => [
      route("/", {
        loader: () => reply(),
        component: ({ data }) => <p>{data}</p>,
      }),
    ],
  });
  const stop = router.$view.listen(() => {});
  const html = () => renderToStaticMarkup(<router.Routes />);
  await Bun.sleep(0);

  reply = () => Promise.reject(new Error("boom"));
  const interrupted = router.refresh();
  await expect(router.refresh()).rejects.toThrow("boom");
  await interrupted;
  expect(html()).toBe("<p>first</p>");
  expect(router.$view.get()).toMatchObject({ isLoading: false });

  reply = () => Promise.resolve("second");
  await router.refresh();
  expect(html()).toBe("<p>second</p>");
  stop();
});

test("shows an error when a guard throws or redirects forever", async () => {
  const $mode = atom<"throw" | "self" | "loop">("throw");
  const router = createRouter({
    ...fallbacks,
    context: $mode,
    routes: (route) => [
      route("/", {
        guard: ({ context }) => {
          if (context === "throw") throw new Error("boom");
          return redirect(context === "self" ? "/" : "/other");
        },
      }),
      route("/other", { guard: () => redirect("/") }),
    ],
  });
  const stop = router.$view.listen(() => {});
  const html = () => renderToStaticMarkup(<router.Routes />);
  expect(html()).toContain("boom");
  for (const mode of ["self", "loop"] as const) {
    $mode.set(mode);
    await Bun.sleep(0);
    expect(html()).toContain("Guards keep redirecting");
  }
  stop();
});

test("leaves out optional params that are missing", () => {
  let seen: object | undefined;
  const router = createRouter({
    ...fallbacks,
    routes: (route) => [
      route("/", {}),
      route("/users/:tab?", {
        component: ({ params }) => {
          seen = params;
          return null;
        },
      }),
    ],
  });
  const stop = router.$view.listen(() => {});
  router.push("/users/:tab?");
  renderToStaticMarkup(<router.Routes />);
  stop();
  expect(seen).toEqual({});
});

test("refuses two routes with the same path", () => {
  expect(() =>
    createRouter({
      ...fallbacks,
      routes: (route) => [route("/a", {}), route("/a", {})],
    }),
  ).toThrow("Two routes have the path /a");
});

/** Never runs: `bun check` fails if one of these stops being an error. */
export function typeErrors({ router }: ReturnType<typeof createTeamsApp>) {
  // @ts-expect-error A param is missing.
  router.href(MEMBER, { id: "a" });
  // @ts-expect-error So are all of them.
  router.href(MEMBER);
  // @ts-expect-error Not a tab.
  router.href(MEMBER, { teamId: 1, id: "a" }, { tab: "nope" });
  // @ts-expect-error This page reads no search.
  router.href("/", {}, { tab: "logs" });
  // @ts-expect-error Not a page.
  router.href("/nope");
  createRouter({
    ...fallbacks,
    routes: (route) => [
      route("/a/:x", {
        // @ts-expect-error The component expects a string.
        loader: () => 1,
        component: ({ data }: { data: string }) => <p>{data}</p>,
      }),
    ],
  });
}
