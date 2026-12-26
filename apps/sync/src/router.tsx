import { createRouter, pending, redirect } from "@sync/router";
import { api } from "./client";
import { ErrorPage } from "./ErrorPage";
import { NotFound } from "./NotFound";
import { readReset, ResetPassword } from "./ResetPassword";
import { $session } from "./session";
import { SignIn } from "./SignIn";
import { UserFile } from "./UserFile";
import { UserFiles } from "./UserFiles";
import { Users } from "./Users";

export const router = createRouter({
  context: $session,
  notFound: NotFound,
  error: ErrorPage,

  routes: (route) => [
    // For users, so it needs no admin session.
    route("/reset", { loader: readReset, component: ResetPassword }),
    route("", {
      guard: ({ context }) => {
        if (context.kind === "loading") return pending();
        if (context.kind === "failed") throw context.error;
      },
      children: (route) => [
        route("/sign-in", {
          guard: ({ context }) => {
            if (context.kind === "signed-in") return redirect("/");
          },
          component: SignIn,
        }),

        route("", {
          guard: ({ context }) => {
            if (context.kind === "signed-out") return redirect("/sign-in");
          },
          children: (route) => [
            route("/", {
              loader: async () => (await api.admin.users.list()).users,
              component: Users,
            }),
            route("/users/:id", {
              loader: ({ params }) => api.admin.users.files({ id: params.id }),
              component: UserFiles,
            }),
            route("/users/:id/files/:name", {
              search: ({ collection }) => ({ collection }),
              loader: ({ params }) => api.admin.users.file(params),
              component: UserFile,
            }),
          ],
        }),
      ],
    }),
  ],
});
