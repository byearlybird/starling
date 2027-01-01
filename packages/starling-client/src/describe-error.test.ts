import { expect, test, vi } from "vite-plus/test";
import {
  createStarlingClient,
  describeError,
  OtherAccountError,
  StarlingError,
} from "./index";
import { memoryWorker } from "./worker/memory";

let answer: () => Response;
vi.stubGlobal("fetch", async () => answer());

async function signInError(): Promise<unknown> {
  const { account } = createStarlingClient(
    {},
    {
      url: "https://starling.example.com",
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

test("gives what Starling says when it refuses", async () => {
  const message = "Wrong email or password";
  answer = () =>
    Response.json(
      { defined: false, code: "UNAUTHORIZED", status: 401, message },
      { status: 401 },
    );
  const error = await signInError();
  expect(error).toBeInstanceOf(StarlingError);
  expect(error).toMatchObject({ code: "UNAUTHORIZED" });
  expect(describeError(error)).toBe(message);
});

test("says when Starling can't be reached", async () => {
  answer = () => {
    throw new TypeError("Failed to fetch");
  };
  expect(describeError(await signInError())).toContain(
    "Couldn’t reach the server",
  );
});

test("says whose data the device holds", () => {
  const user = { id: "1", email: "grace@example.com", createdAtMs: 0 };
  expect(describeError(new OtherAccountError(user))).toContain(user.email);
});

test("has no words for a proxy's error, a crash, a reply it can't read or a bug", async () => {
  answer = () => new Response("<h1>Bad Gateway</h1>", { status: 502 });
  expect(describeError(await signInError())).toBeNull();
  answer = () => new Response(null, { status: 500 });
  expect(describeError(await signInError())).toBeNull();
  answer = () => Response.json({ unexpected: true });
  expect(describeError(await signInError())).toBeNull();
  expect(describeError(new TypeError("x is undefined"))).toBeNull();
  expect(describeError("thrown text")).toBeNull();
});
