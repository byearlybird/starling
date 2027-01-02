import { expect, test } from "bun:test";
import { createStarlingClient, describeError, StarlingError } from "./index";
import { memoryWorker } from "./worker/memory";

/** The error of a sign-in that Starling answers with `answer`. */
async function signInError(answer: () => Response): Promise<unknown> {
  const server = Bun.serve({ port: 0, fetch: answer });
  const { account } = createStarlingClient(
    {},
    {
      url: server.url.href,
      storage: { getItem: () => null, setItem() {} },
      worker: () => memoryWorker({}),
      open: {},
    },
  );
  try {
    await account.signIn({
      email: "ada@example.com",
      password: "a long enough password",
    });
    return null;
  } catch (error) {
    return error;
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
