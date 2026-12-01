import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { Pressable, Text, View } from "react-native";
import {
  useTranslation,
  type PluginSurfaceProps,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { HostSettingsScreen } from "../client/host-settings.js";
import { messages } from "../client/messages.js";
import { ReviewPanel } from "../client/review-panel.js";
import { WorkflowRunsPanelView } from "../client/workflow-runs-panel.js";
import { theme } from "./host";
import logoSvgUrl from "../assets/logo.svg";

/**
 * Fictional showcase shell: renders the real `client/` components against the
 * Acme fixtures. `?view=dag|review|settings|logo` selects a single stage for
 * `npm run screenshots`; without a view a tab bar exposes all stages.
 */
Reflect.set(globalThis, "global", globalThis);

const win = Reflect.get(globalThis, "window") as { location: { search: string } } | undefined;
const ALLOWED_VIEWS = new Set(["dag", "review", "settings", "logo"]);
const search = new URLSearchParams(win?.location.search ?? "");
const rawView = search.get("view");
const view = rawView && ALLOWED_VIEWS.has(rawView) ? rawView : null;
const compactView = search.get("compact") === "1";
const doc = Reflect.get(globalThis, "document") as {
  body: { style: { background: string } };
  getElementById(id: string): object | null;
};
doc.body.style.background = view === "logo" ? "transparent" : theme.colors.surface0;

const desktopLayout = {
  compact: false,
  platform: "web",
  width: 1280,
  height: 820,
} as unknown as PluginWorkspacePanelProps["layout"];

const mobileLayout = {
  compact: true,
  platform: "web",
  width: 390,
  height: 844,
} as unknown as PluginWorkspacePanelProps["layout"];

const panelNavigation = {
  openWorkspace: () => {},
  openAgent: () => {},
} as unknown as PluginWorkspacePanelProps["navigation"];

const surfaceProps = {
  theme,
  host: { id: "mac-studio-01", label: "mac-studio-01" },
  navigation: panelNavigation,
} as unknown as PluginSurfaceProps;

function WorkbenchStage({ compact, stage }: { compact: boolean; stage: "dag" | "review" }) {
  const props = {
    workspaceId: "ws-storefront-checkout",
    theme,
    layout: compact ? mobileLayout : desktopLayout,
    navigation: panelNavigation,
  } as unknown as PluginWorkspacePanelProps;
  const content =
    stage === "review" ? <ReviewPanel {...props} /> : <WorkflowRunsPanelView {...props} />;
  return (
    <View style={{ flex: 1, height: "100%", backgroundColor: theme.colors.surface0 }}>
      {content}
    </View>
  );
}

function SettingsStage() {
  return (
    <View
      style={{
        flex: 1,
        height: "100%",
        paddingHorizontal: 18,
        paddingTop: 14,
        paddingBottom: 18,
        backgroundColor: theme.colors.surface0,
      }}
    >
      <HostSettingsScreen {...surfaceProps} />
    </View>
  );
}

function LogoStage() {
  return (
    <View
      testID="logo-stage"
      style={{
        width: 512,
        height: 512,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {createElement("img", {
        src: logoSvgUrl,
        width: 512,
        height: 512,
        alt: "Gitea Workflow logo",
      })}
    </View>
  );
}

const DEMO_TABS = [
  { id: "dag", labelKey: "previewShell.tabs.dag" },
  { id: "review", labelKey: "previewShell.tabs.review" },
  { id: "settings", labelKey: "previewShell.tabs.settings" },
] as const;

function SingleStage({ activeView }: { activeView: string }) {
  if (activeView === "review") {
    return <WorkbenchStage compact={compactView} stage="review" />;
  }
  if (activeView === "settings") {
    return <SettingsStage />;
  }
  if (activeView === "logo") {
    return <LogoStage />;
  }
  return <WorkbenchStage compact={compactView} stage="dag" />;
}

function PreviewApp() {
  const { t } = useTranslation(messages);
  const [tab, setTab] = useState<string>(view ?? "dag");

  if (view) {
    return <SingleStage activeView={view} />;
  }

  return (
    <View style={{ flex: 1, height: "100%", backgroundColor: theme.colors.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          gap: 8,
          alignItems: "center",
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
        }}
      >
        {DEMO_TABS.map((demoTab) => (
          <Pressable
            key={demoTab.id}
            accessibilityRole="button"
            onPress={() => setTab(demoTab.id)}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 6,
              backgroundColor: tab === demoTab.id ? theme.colors.accent : theme.colors.surface2,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color:
                  tab === demoTab.id ? theme.colors.accentForeground : theme.colors.foregroundMuted,
              }}
            >
              {t(demoTab.labelKey)}
            </Text>
          </Pressable>
        ))}
        <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted, marginLeft: "auto" }}>
          {t("previewShell.disclaimer")}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <SingleStage activeView={tab} />
      </View>
    </View>
  );
}

const rootElement = doc.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<PreviewApp />);
}
