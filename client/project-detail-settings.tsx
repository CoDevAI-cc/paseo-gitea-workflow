import React, { useMemo } from "react";
import { View, Text } from "react-native";
import { useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsSection,
  SettingsSwitch,
  SettingsSelect,
  SettingsInput,
  SettingsRow,
  SettingsAction,
} from "@getpaseo/plugin/client/ui";
import type { GiteaIdentitySummary, GiteaProjectDiagnostic } from "../shared/types.js";
import {
  buildGiteaIdentityOptions,
  getAgentChangeModeOptions,
  isLegacyWorkflowPolicy,
  type SelectOption,
} from "./host-settings.js";
import { messages, type GiteaWorkflowTranslateFn } from "./messages.js";
import { PromptEditorField } from "./prompt-editor-field.js";
import {
  DEFAULT_AGENT_AUTO_PROMPT,
  DEFAULT_AGENT_PLAN_PROMPT,
  DEFAULT_AGENT_REVIEW_PROMPT,
  PROMPT_PLACEHOLDERS,
} from "../shared/prompts.js";

function getProjectWorkflowPolicyOptions(
  currentValue: string | undefined,
  t: GiteaWorkflowTranslateFn,
) {
  const options: Array<{ label: string; value: string }> = [
    { label: t("settings.inheritGlobal"), value: "" },
    { label: t("settings.workflowPolicies.directPr"), value: "direct_pr" },
    { label: t("settings.workflowPolicies.grillPlan"), value: "grill_plan" },
  ];
  if (currentValue && isLegacyWorkflowPolicy(currentValue)) {
    options.push({
      label: t("settings.legacyPolicy", { value: currentValue }),
      value: currentValue,
    });
  }
  return options;
}

function getPreferIssueAssigneeOverrideValue(override?: boolean): string {
  if (override === true) return "true";
  if (override === false) return "false";
  return "";
}

function parsePreferIssueAssigneeOverrideValue(val: string): boolean | undefined {
  if (val === "true") return true;
  if (val === "false") return false;
  return undefined;
}

function formatConnectionStatusLabel(
  status: string | undefined,
  t: GiteaWorkflowTranslateFn,
): string {
  switch (status) {
    case "connected":
      return t("settings.project.connectionStates.connected");
    case "unauthorized":
      return t("settings.project.connectionStates.unauthorized");
    case "unreachable":
      return t("settings.project.connectionStates.unreachable");
    case "not_gitea":
      return t("settings.project.connectionStates.not_gitea");
    default:
      return t("settings.project.connectionStates.unknown");
  }
}

export interface ProjectDetailSettingsProps {
  projectId: string;
  diagnostic?: GiteaProjectDiagnostic;
  identities?: GiteaIdentitySummary[];
  settings: any;
  theme: PluginSurfaceProps["theme"];
  onBack: () => void;
  onIdentityChanged?: () => void;
}

export function ProjectDetailSettings({
  projectId,
  diagnostic,
  identities,
  settings,
  theme,
  onBack,
  onIdentityChanged,
}: ProjectDetailSettingsProps) {
  const { t } = useTranslation(messages);
  const values = settings.values;
  const projectSettings = values.projects[projectId] ?? {
    enabled: false,
    readyLabel: "agent-ready",
  };

  const preferIssueAssigneeOverrideOptions: SelectOption[] = [
    { label: t("settings.inheritGlobal"), value: "" },
    { label: t("settings.project.assigneeOn"), value: "true" },
    { label: t("settings.project.assigneeOff"), value: "false" },
  ];

  const mutedColor = useMemo(() => ({ color: theme.colors.foregroundMuted }), [theme]);

  const toggleEnabled = (enabled: boolean) => {
    const updated = {
      ...values.projects,
      [projectId]: {
        ...projectSettings,
        enabled,
      },
    };
    void settings.save({ ...values, projects: updated }, settings.revision);
  };

  return (
    <View style={{ flex: 1 }}>
      <SettingsSection
        title={t("settings.sections.projectConfig", { name: diagnostic?.projectName || projectId })}
      >
        <SettingsCard>
          <SettingsSwitch
            label={t("settings.project.enabledLabel")}
            hint={t("settings.project.enabledHint")}
            value={projectSettings.enabled}
            disabled={settings.saving || diagnostic?.connectionStatus !== "connected"}
            onValueChange={toggleEnabled}
          />
          <SettingsInput
            label={t("settings.project.baseBranchLabel")}
            hint={t("settings.project.baseBranchHint")}
            initialValue={projectSettings.baseBranch || ""}
            disabled={settings.saving}
            onChangeText={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  baseBranch: val.trim() || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsSelect
            label={t("settings.project.identityLabel")}
            hint={t("settings.project.identityHint")}
            value={projectSettings.giteaIdentityOverride || ""}
            options={buildGiteaIdentityOptions(
              identities ?? [],
              projectSettings.giteaIdentityOverride,
              true,
              t,
            )}
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  giteaIdentityOverride: val || undefined,
                },
              };
              void Promise.resolve(
                settings.save({ ...values, projects: updated }, settings.revision),
              ).then(() => {
                onIdentityChanged?.();
              });
            }}
          />
          <SettingsSelect
            label={t("settings.project.assigneeLabel")}
            hint={t("settings.project.assigneeHint")}
            value={getPreferIssueAssigneeOverrideValue(projectSettings.preferIssueAssigneeOverride)}
            options={preferIssueAssigneeOverrideOptions}
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  preferIssueAssigneeOverride: parsePreferIssueAssigneeOverrideValue(val),
                },
              };
              void Promise.resolve(
                settings.save({ ...values, projects: updated }, settings.revision),
              ).then(() => {
                onIdentityChanged?.();
              });
            }}
          />
          <SettingsSelect
            label={t("settings.project.policyLabel")}
            hint={t("settings.project.policyHint")}
            value={projectSettings.workflowPolicyOverride || ""}
            options={
              getProjectWorkflowPolicyOptions(projectSettings.workflowPolicyOverride, t) as any
            }
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  workflowPolicyOverride: (val || undefined) as any,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsSelect
            label={t("settings.project.harnessModeLabel")}
            hint={t("settings.project.harnessModeHint")}
            value={projectSettings.harnessModeOverride || ""}
            options={
              [
                { label: t("settings.inheritGlobal"), value: "" },
                { label: t("settings.harness.projectModes.auto"), value: "auto" },
                {
                  label: t("settings.harness.projectModes.providerLocked"),
                  value: "provider_locked",
                },
                { label: t("settings.harness.projectModes.disabled"), value: "disabled" },
              ] as any
            }
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  harnessModeOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsSelect
            label={t("settings.project.providerLabel")}
            hint={t("settings.project.providerHint")}
            value={projectSettings.agentProviderOverride || ""}
            options={
              [
                { label: t("settings.inheritGlobal"), value: "" },
                { label: "Claude Code", value: "claude" },
                { label: "Codex", value: "codex" },
                { label: "Google Antigravity", value: "antigravity" },
                { label: "OpenCode", value: "opencode" },
                { label: "Pi", value: "pi" },
              ] as any
            }
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const currentMode = projectSettings.agentChangeModeOverride;
              let nextMode = currentMode;
              if (val === "claude" && currentMode === "full-access") {
                nextMode = "bypassPermissions";
              } else if (
                (val === "codex" || val === "pi") &&
                (currentMode === "bypassPermissions" || currentMode === "acceptEdits")
              ) {
                nextMode = "full-access";
              }
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentProviderOverride: val || undefined,
                  agentChangeModeOverride: nextMode || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsSelect
            label={t("settings.project.reviewProviderLabel")}
            hint={t("settings.project.reviewProviderHint")}
            value={projectSettings.reviewProviderOverride || ""}
            options={
              [
                { label: t("settings.inheritGlobal"), value: "" },
                { label: "Claude Code", value: "claude" },
                { label: "Codex", value: "codex" },
                { label: "Google Antigravity", value: "antigravity" },
                { label: "OpenCode", value: "opencode" },
                { label: "Pi", value: "pi" },
              ] as any
            }
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  reviewProviderOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsSelect
            label={t("settings.project.changeModeLabel")}
            hint={t("settings.project.changeModeHint")}
            value={projectSettings.agentChangeModeOverride || ""}
            options={
              getAgentChangeModeOptions(
                projectSettings.agentProviderOverride || values.agentProvider,
                true,
                t,
              ) as any
            }
            disabled={settings.saving}
            onValueChange={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentChangeModeOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsInput
            label={t("settings.project.modelLabel")}
            hint={t("settings.project.modelHint")}
            initialValue={projectSettings.agentModelOverride || ""}
            disabled={settings.saving}
            onChangeText={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentModelOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.promptOverrides")}>
        <SettingsCard>
          <SettingsRow
            label={t("settings.host.variablesLabel")}
            hint={PROMPT_PLACEHOLDERS.map((p) => `{{${p.key}}}`).join(", ")}
          />
          <PromptEditorField
            label={t("settings.project.autoPromptLabel")}
            hint={t("settings.project.promptHint")}
            value={projectSettings.agentAutoPromptOverride ?? ""}
            actionLabel={t("settings.project.fillAutoAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.project.promptPlaceholder")}
            onAction={() => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentAutoPromptOverride: DEFAULT_AGENT_AUTO_PROMPT,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
            onChangeText={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentAutoPromptOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <PromptEditorField
            label={t("settings.project.planPromptLabel")}
            hint={t("settings.project.promptHint")}
            value={projectSettings.agentPlanPromptOverride ?? ""}
            actionLabel={t("settings.project.fillPlanAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.project.promptPlaceholder")}
            onAction={() => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentPlanPromptOverride: DEFAULT_AGENT_PLAN_PROMPT,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
            onChangeText={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentPlanPromptOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <PromptEditorField
            label={t("settings.project.reviewPromptLabel")}
            hint={t("settings.project.promptHint")}
            value={projectSettings.agentReviewPromptOverride ?? ""}
            actionLabel={t("settings.project.fillReviewAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.project.promptPlaceholder")}
            onAction={() => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentReviewPromptOverride: DEFAULT_AGENT_REVIEW_PROMPT,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
            onChangeText={(val: string) => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentReviewPromptOverride: val || undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
          <SettingsAction
            label=""
            actionLabel={t("settings.project.clearOverridesAction")}
            disabled={settings.saving}
            onPress={() => {
              const updated = {
                ...values.projects,
                [projectId]: {
                  ...projectSettings,
                  agentAutoPromptOverride: undefined,
                  agentPlanPromptOverride: undefined,
                  agentReviewPromptOverride: undefined,
                },
              };
              void settings.save({ ...values, projects: updated }, settings.revision);
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.triggerLabels")}>
        <SettingsCard>
          <SettingsRow
            label={t("settings.host.agentAutoLabel")}
            hint={t("settings.host.agentAutoHint")}
          />
          <SettingsRow
            label={t("settings.host.agentPlanLabel")}
            hint={t("settings.host.agentPlanHint")}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.diagnostics")}>
        <SettingsCard>
          <SettingsRow label={t("settings.project.giteaUrlLabel")}>
            <Text style={mutedColor}>{diagnostic?.baseUrl || t("settings.project.unknown")}</Text>
          </SettingsRow>
          <SettingsRow label={t("settings.project.repoLabel")}>
            <Text style={mutedColor}>
              {diagnostic?.repoOwner
                ? `${diagnostic.repoOwner}/${diagnostic.repoName}`
                : t("settings.project.unresolved")}
            </Text>
          </SettingsRow>
          <SettingsRow label={t("settings.project.authSourceLabel")}>
            <Text style={mutedColor}>
              {diagnostic?.authSource || t("settings.project.authNone")}
            </Text>
          </SettingsRow>
          <SettingsRow label={t("settings.project.connectionLabel")}>
            <Text
              style={{
                color:
                  diagnostic?.connectionStatus === "connected"
                    ? theme.colors.statusSuccess
                    : theme.colors.statusDanger,
              }}
            >
              {formatConnectionStatusLabel(diagnostic?.connectionStatus, t)}
            </Text>
          </SettingsRow>
          {diagnostic?.activeIdentity ? (
            <SettingsRow label={t("settings.project.activeIdentityLabel")}>
              <Text style={mutedColor}>
                {`${diagnostic.activeIdentity.name} (@${diagnostic.activeIdentity.giteaUsername || diagnostic.activeIdentity.id} · ${diagnostic.activeIdentity.source})`}
              </Text>
            </SettingsRow>
          ) : null}
          {diagnostic?.errorMessage ? (
            <SettingsRow label={t("settings.project.diagnosticDetailLabel")}>
              <Text style={{ color: theme.colors.statusDanger }}>{diagnostic.errorMessage}</Text>
            </SettingsRow>
          ) : null}
          {diagnostic?.agentTeam ? (
            <SettingsRow label={t("settings.project.agentTeamLabel")}>
              <Text style={mutedColor}>
                {t("settings.project.agentTeamValue", {
                  slug: diagnostic.agentTeam.projectSlug,
                  preset: diagnostic.agentTeam.preset,
                  count: diagnostic.agentTeam.rolesCount,
                })}
              </Text>
            </SettingsRow>
          ) : null}
          <SettingsAction
            label=""
            actionLabel={t("settings.project.backToList")}
            onPress={onBack}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
