import type { PluginClientContext } from "@getpaseo/plugin/client";
import { GiteaWorkbenchPanel } from "./client/gitea-workbench-panel.js";
import { HostSettingsScreen } from "./client/host-settings.js";
import { messages } from "./client/messages.js";
import { bootstrapPollerRpc } from "./shared/contracts.js";

export default function contribute(plugin: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  if (typeof plugin.rpc === "function") {
    void plugin.rpc(bootstrapPollerRpc, {}).catch(() => {});
  }

  cleanups.push(
    plugin.addWorkspacePanel({
      id: "gitea-workflow-review",
      title: messages.message("plugin.name"),
      icon: "GitPullRequest",
      context: "workspace",
      locations: ["workspace", "explorer"],
      Component: (props) => <GiteaWorkbenchPanel {...props} />,
    }),
  );

  if (typeof plugin.addCommandCenterItem === "function") {
    cleanups.push(
      plugin.addCommandCenterItem({
        id: "open-gitea-workflow",
        title: messages.message("plugin.openWorkbench"),
        icon: "GitPullRequest",
        context: "workspace",
        onSelect({ openPanel }) {
          openPanel("gitea-workflow-review");
        },
      }),
    );
  }

  cleanups.push(
    plugin.addSettingsScreen({
      id: "config",
      title: messages.message("plugin.name"),
      icon: "GitBranch",
      Component: (props) => <HostSettingsScreen {...props} />,
    }),
  );

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
