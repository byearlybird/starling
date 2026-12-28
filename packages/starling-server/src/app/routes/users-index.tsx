import { createPage } from "@byearlybird/router/react";
import { EmptyState } from "@byearlybird/ui";
import { UserIcon } from "@phosphor-icons/react";

export const usersIndexPage = createPage("/admin", { component: NoUserOpen });

function NoUserOpen() {
  return (
    <div className="flex h-full p-6">
      <EmptyState
        icon={UserIcon}
        title="No user open"
        detail="Open one to see their databases and records."
      />
    </div>
  );
}
