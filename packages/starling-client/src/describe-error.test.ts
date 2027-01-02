import { expect, test } from "bun:test";
import { createStarlingClient, describeError, StarlingError } from "./index";
import { memoryWorker } from "./worker/memory";

/** The error of a sign-in to a Starling at `url`. */
async function signInErrorAt(url: string): Promise<unknown> {
  const { account } = createStarlingClient(
    {},
    {
      url,
      storage: { getItem: () => null, setItem() {} },
      worker: () => memoryWorker({}),
      open: {},
    },
  );
  return account
    .signIn({ email: "ada@example.com", password: "a long enough password" })
    .then(
      () => null,
      (error: unknown) => error,
    );
}

/** The error of a sign-in that Starling answers with `answer`. */
async function signInError(answer: () => Response): Promise<unknown> {
  const server = Bun.serve({ port: 0, fetch: answer });
  try {
    return await signInErrorAt(server.url.href);
  } finally {
    await server.stop(true);
  }
}

test("gives what Starling says when it refuses", async () => {
  const message = "Wrong email or password";
  const error = await signInError(() =>
    Response.json(
      { defined: false, code: "UNAUTHORIZED", status: 401, message },
      { status: 401 },
    ),
  );
  expect(error).toBeInstanceOf(StarlingError);
  expect(error).toMatchObject({ code: "UNAUTHORIZED" });
  expect(describeError(error)).toBe(message);
});

test("says when Starling can't be reached", async () => {
  expect(describeError(await signInErrorAt("http://localhost:1"))).toContain(
    "Couldn’t reach the server",
  );
});

test("has no words for a proxy's error, a crash, a reply it can't read or a bug", async () => {
  const answers = [
    () => new Response("<h1>Bad Gateway</h1>", { status: 502 }),
    () => new Response(null, { status: 500 }),
    () => Response.json({ unexpected: true }),
  ];
  for (const answer of answers)
    expect(describeError(await signInError(answer))).toBeNull();
  expect(describeError(new TypeError("x is undefined"))).toBeNull();
  expect(describeError("thrown text")).toBeNull();
});
