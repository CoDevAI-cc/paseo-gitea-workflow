import React, { useCallback, useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import {
  useSettings,
  useRpc,
  useTranslation,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  Modal,
  SettingsCard,
  SettingsSection,
  SettingsSwitch,
  SettingsSelect,
  SettingsInput,
  SettingsRow,
  SettingsAction,
} from "@getpaseo/plugin/client/ui";
import { giteaSettingsDefinition } from "../shared/settings.js";
import { diagnoseProjectsRpc, syncGiteaIdentitiesRpc } from "../shared/contracts.js";
import type {
  GiteaHostSettings,
  GiteaIdentitySummary,
  GiteaProjectDiagnostic,
} from "../shared/types.js";
import { messages, type GiteaWorkflowTranslateFn } from "./messages.js";
import zhCN from "./locales/zh-CN.json";
import { ProjectDetailSettings } from "./project-detail-settings.js";
import { PromptEditorField } from "./prompt-editor-field.js";
import {
  DEFAULT_AGENT_AUTO_PROMPT,
  DEFAULT_AGENT_PLAN_PROMPT,
  DEFAULT_AGENT_REVIEW_PROMPT,
  PROMPT_PLACEHOLDERS,
} from "../shared/prompts.js";

function fallbackTranslate(key: string, params?: Record<string, string | number>): string {
  let cursor: unknown = zhCN;
  for (const part of key.split(".")) {
    if (cursor && typeof cursor === "object" && part in (cursor as Record<string, unknown>)) {
      cursor = (cursor as Record<string, unknown>)[part];
    } else {
      return key;
    }
  }
  let text = typeof cursor === "string" ? cursor : key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{{${k}}}`, String(v));
    }
  }
  return text;
}

export function getAgentChangeModeOptions(
  provider?: string,
  isOverride = false,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
) {
  const p = (provider || "claude").toLowerCase();
  const options = [];
  if (isOverride) {
    options.push({ label: t("settings.inheritGlobal"), value: "" });
  }

  if (p.includes("codex")) {
    options.push(
      { label: t("settings.changeModes.defaultPermissions"), value: "auto" },
      { label: t("settings.changeModes.autoReview"), value: "auto-review" },
      { label: t("settings.changeModes.fullAccessNoPrompt"), value: "full-access" },
    );
  } else if (p.includes("claude")) {
    options.push(
      { label: t("settings.changeModes.autoMode"), value: "auto" },
      { label: t("settings.changeModes.defaultPermissions"), value: "default" },
      { label: t("settings.changeModes.acceptEdits"), value: "acceptEdits" },
      { label: t("settings.changeModes.bypassPermissions"), value: "bypassPermissions" },
      { label: t("settings.changeModes.planMode"), value: "plan" },
    );
  } else if (p.includes("opencode")) {
    options.push(
      { label: t("settings.changeModes.build"), value: "build" },
      { label: t("settings.changeModes.fullAccessBuild"), value: "full-access" },
      { label: t("settings.changeModes.planMode"), value: "plan" },
    );
  } else {
    options.push(
      { label: t("settings.changeModes.defaultMode"), value: "auto" },
      { label: t("settings.changeModes.fullAccess"), value: "full-access" },
      { label: t("settings.changeModes.planMode"), value: "plan" },
    );
  }
  return options;
}

const LEGACY_WORKFLOW_POLICIES = new Set(["full_superpowers", "issue_preapproved", "unattended"]);

export function isLegacyWorkflowPolicy(value?: string): boolean {
  return Boolean(value && LEGACY_WORKFLOW_POLICIES.has(value));
}

export function getWorkflowPolicyOptions(
  currentValue?: string,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
) {
  const options: Array<{ label: string; value: string }> = [
    { label: t("settings.workflowPolicies.directPrRecommended"), value: "direct_pr" },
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

function formatHarnessStatusHint(
  harnessStatus: {
    available: boolean;
    enabled: boolean;
    specialistsCount?: number;
  },
  t: GiteaWorkflowTranslateFn,
): string {
  if (harnessStatus.available && harnessStatus.enabled) {
    return t("settings.harness.connected", { count: harnessStatus.specialistsCount ?? 0 });
  }
  return t("settings.harness.disabled");
}

export function formatIdentityOptionLabel(
  item: GiteaIdentitySummary,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
): string {
  const sourceTag =
    item.source === "team-collab" ? "Team Collab" : item.source === "tea" ? "tea" : "gt";
  const usernameTag = item.giteaUsername ? `@${item.giteaUsername}` : `@${item.id}`;
  let credStatus = t("settings.identities.noCredentials");
  if (item.hasToken && item.hasSshKey) {
    credStatus = t("settings.identities.tokenAndSsh");
  } else if (item.hasToken) {
    credStatus = t("settings.identities.tokenReady");
  } else if (item.hasSshKey) {
    credStatus = t("settings.identities.sshOnly");
  }
  return `${item.name} (${usernameTag} · ${sourceTag} · ${credStatus})`;
}

export type SelectOption = React.ComponentProps<typeof SettingsSelect>["options"][number];

export function buildGiteaIdentityOptions(
  identities: readonly GiteaIdentitySummary[],
  currentValue?: string,
  isProjectOverride = false,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
): SelectOption[] {
  const defaultLabel = isProjectOverride
    ? t("settings.identities.inheritIdentity")
    : t("settings.identities.autoMatch");
  const options: SelectOption[] = [{ label: defaultLabel, value: "" }];
  for (const item of identities) {
    options.push({
      label: formatIdentityOptionLabel(item, t),
      value: item.id,
    });
  }
  if (currentValue && !identities.some((i) => i.id === currentValue)) {
    options.push({
      label: t("settings.identities.currentSelected", { value: currentValue }),
      value: currentValue,
    });
  }
  return options;
}

export function formatIdentityRosterHint(
  identities: readonly GiteaIdentitySummary[],
  teamCollabStatus: { available: boolean; membersCount: number } | null,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
): string {
  if (teamCollabStatus?.available) {
    return t("settings.identities.rosterConnected", { count: identities.length });
  }
  return t("settings.identities.rosterGt", { count: identities.length });
}

export const formatTeamCollabHint = formatIdentityRosterHint;

export function formatProjectDiagnosticHint(
  proj: GiteaProjectDiagnostic,
  t: GiteaWorkflowTranslateFn = fallbackTranslate as GiteaWorkflowTranslateFn,
): string {
  if (proj.connectionStatus === "connected") {
    const authLabel = proj.activeIdentity
      ? `@${proj.activeIdentity.giteaUsername || proj.activeIdentity.id} · ${proj.authSource}`
      : proj.authSource;
    let baseText = t("settings.diagnostics.connected", {
      auth: authLabel,
      count: proj.pendingIssueCount ?? 0,
    });
    if (proj.agentTeam && proj.agentTeam.rolesCount > 0) {
      baseText += t("settings.diagnostics.teamSuffix", {
        preset: proj.agentTeam.preset,
        rolesCount: proj.agentTeam.rolesCount,
      });
    }
    return baseText;
  }
  if (proj.connectionStatus === "unauthorized") {
    return proj.errorMessage || t("settings.diagnostics.missingToken");
  }
  return t("settings.diagnostics.nonGiteaRemote");
}

function useOptionalPluginRpc<TInput, TOutput>(
  rpcDef: any,
  useRpcHook: typeof useRpc | undefined,
  fallbackCaller: (input: TInput) => Promise<TOutput>,
): (input: TInput) => Promise<TOutput> {
  const hook = useRpcHook ?? useRpc;
  try {
    return hook(rpcDef) as (input: TInput) => Promise<TOutput>;
  } catch {
    return fallbackCaller;
  }
}

export interface HostSettingsScreenProps extends PluginSurfaceProps {
  useSettingsHook?: (def: any) => any;
  useRpcHook?: typeof useRpc;
  settingsOverride?: any;
  diagnosticsOverride?: GiteaProjectDiagnostic[];
  identitiesOverride?: GiteaIdentitySummary[];
}

export function HostSettingsScreen({
  theme,
  useSettingsHook,
  useRpcHook,
  settingsOverride,
  diagnosticsOverride,
  identitiesOverride,
}: HostSettingsScreenProps) {
  const { t } = useTranslation(messages);
  const settings = useSettingsHook
    ? useSettingsHook(giteaSettingsDefinition)
    : (settingsOverride ?? useSettings(giteaSettingsDefinition));

  const defaultRpcCaller = useCallback(
    async (
      _input: Record<string, never> = {},
    ): Promise<{
      diagnostics: GiteaProjectDiagnostic[];
      identities?: GiteaIdentitySummary[];
      teamCollabStatus?: { available: boolean; membersCount: number };
      harnessStatus?: { available: boolean; enabled: boolean; specialistsCount?: number };
    }> => ({
      diagnostics: diagnosticsOverride ?? [],
      identities: identitiesOverride,
    }),
    [diagnosticsOverride, identitiesOverride],
  );
  const rpcFunc = useOptionalPluginRpc(diagnoseProjectsRpc, useRpcHook, defaultRpcCaller);
  const diagnoseProjects = diagnosticsOverride ? defaultRpcCaller : rpcFunc;

  const defaultSyncRpcCaller = useCallback(
    async (
      _input: Record<string, never> = {},
    ): Promise<{
      syncedCount: number;
      identities: GiteaIdentitySummary[];
    }> => ({
      syncedCount: (identitiesOverride ?? []).length,
      identities: identitiesOverride ?? [],
    }),
    [identitiesOverride],
  );
  const syncIdentities = useOptionalPluginRpc(
    syncGiteaIdentitiesRpc,
    useRpcHook,
    defaultSyncRpcCaller,
  );

  const [diagnostics, setDiagnostics] = useState<GiteaProjectDiagnostic[]>(
    diagnosticsOverride ?? [],
  );
  const [identities, setIdentities] = useState<GiteaIdentitySummary[]>(identitiesOverride ?? []);
  const [teamCollabStatus, setTeamCollabStatus] = useState<{
    available: boolean;
    membersCount: number;
  } | null>(null);
  const [syncingIdentities, setSyncingIdentities] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [harnessStatus, setHarnessStatus] = useState<{
    available: boolean;
    enabled: boolean;
    specialistsCount?: number;
  } | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState(null as string | null);
  const [confirming, setConfirming] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<unknown> | void;
  } | null>(null);

  const refreshDiagnostics = useCallback(async () => {
    if (diagnosticsOverride) return;
    try {
      const res = await diagnoseProjects({});
      setDiagnostics(res?.diagnostics ?? []);
      if (res?.identities) {
        setIdentities(res.identities);
      } else if (identitiesOverride) {
        setIdentities(identitiesOverride);
      }
      setTeamCollabStatus(res?.teamCollabStatus ?? null);
      setHarnessStatus(res?.harnessStatus ?? null);
    } catch {
      // ignore
    }
  }, [diagnoseProjects, diagnosticsOverride, identitiesOverride]);

  const handleSyncIdentities = useCallback(async () => {
    setSyncingIdentities(true);
    setSyncError(null);
    try {
      const res = await syncIdentities({});
      if (res?.identities) {
        setIdentities(res.identities);
      }
      await refreshDiagnostics();
    } catch (err) {
      setSyncError((err as Error)?.message || t("settings.identities.syncFailed"));
    } finally {
      setSyncingIdentities(false);
    }
  }, [syncIdentities, refreshDiagnostics, t]);

  React.useEffect(() => {
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const textColor = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  const mutedColor = useMemo(() => ({ color: theme.colors.foregroundMuted }), [theme]);

  if (settings.status === "loading") {
    return (
      <SettingsSection title={t("plugin.name")}>
        <Text style={mutedColor}>{t("settings.loading")}</Text>
      </SettingsSection>
    );
  }

  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("plugin.name")}>
        <Text style={{ color: theme.colors.statusDanger }}>
          {settings.error || t("settings.loadFailed")}
        </Text>
        <SettingsAction
          label={t("settings.retry")}
          actionLabel={t("settings.reload")}
          onPress={settings.reload}
        />
      </SettingsSection>
    );
  }

  const values: GiteaHostSettings = settings.values;

  const toggleGlobalEnabled = (enabled: boolean) => {
    if (enabled) {
      setPendingConfirm({
        title: t("settings.confirm.enableAutomationTitle"),
        message: t("settings.confirm.enableAutomationMessage"),
        confirmLabel: t("settings.confirm.enableAutomationConfirm"),
        onConfirm: () => settings.save({ ...values, enabled: true }, settings.revision),
      });
      return;
    }
    void settings.save({ ...values, enabled }, settings.revision);
  };

  const changePolicy = (policy: string) => {
    void settings.save({ ...values, workflowPolicy: policy as any }, settings.revision);
  };

  const changeMaxRepairCycles = (cyclesStr: string) => {
    void settings.save(
      { ...values, maxAutomaticRepairCycles: parseInt(cyclesStr, 10) },
      settings.revision,
    );
  };

  const changeInterval = (secondsStr: string) => {
    void settings.save(
      { ...values, pollIntervalSeconds: parseInt(secondsStr, 10) },
      settings.revision,
    );
  };

  const changeRetention = (daysStr: string) => {
    void settings.save(
      { ...values, evidenceRetentionDays: parseInt(daysStr, 10) },
      settings.revision,
    );
  };

  const toggleProject = (projectId: string, currentEnabled: boolean) => {
    const saveProjectToggle = () => {
      const existing = values.projects[projectId] ?? {
        enabled: false,
        readyLabel: "agent-ready",
      };
      const updatedProjects = {
        ...values.projects,
        [projectId]: {
          ...existing,
          enabled: !currentEnabled,
        },
      };
      return settings.save({ ...values, projects: updatedProjects }, settings.revision);
    };
    if (!currentEnabled) {
      setPendingConfirm({
        title: t("settings.confirm.authorizeProjectTitle"),
        message: t("settings.confirm.authorizeProjectMessage", { projectId }),
        confirmLabel: t("settings.confirm.authorizeProjectConfirm"),
        onConfirm: saveProjectToggle,
      });
      return;
    }
    saveProjectToggle();
  };

  if (selectedProjectId) {
    const projDiag = diagnostics.find((d) => d.projectId === selectedProjectId);
    return (
      <ProjectDetailSettings
        projectId={selectedProjectId}
        diagnostic={projDiag}
        identities={identities}
        settings={settings}
        theme={theme}
        onBack={() => setSelectedProjectId(null)}
        onIdentityChanged={() => void refreshDiagnostics()}
      />
    );
  }

  const repairCycleOptions = [
    { label: t("settings.repairCycles.0"), value: "0" },
    { label: t("settings.repairCycles.1"), value: "1" },
    { label: t("settings.repairCycles.2"), value: "2" },
    { label: t("settings.repairCycles.3"), value: "3" },
    { label: t("settings.repairCycles.4"), value: "4" },
    { label: t("settings.repairCycles.5"), value: "5" },
  ];

  const intervalOptions = [
    { label: t("settings.intervals.30"), value: "30" },
    { label: t("settings.intervals.60"), value: "60" },
    { label: t("settings.intervals.120"), value: "120" },
    { label: t("settings.intervals.300"), value: "300" },
  ];

  const retentionOptions = [
    { label: t("settings.retentions.30"), value: "30" },
    { label: t("settings.retentions.90"), value: "90" },
    { label: t("settings.retentions.180"), value: "180" },
    { label: t("settings.retentions.365"), value: "365" },
  ];

  return (
    <View style={{ flex: 1 }}>
      <SettingsSection title={t("settings.sections.automation")}>
        <SettingsCard>
          <Pressable
            testID="global-enabled-switch"
            onPress={() => toggleGlobalEnabled(!values.enabled)}
          >
            <SettingsSwitch
              label={t("settings.host.enabledLabel")}
              hint={t("settings.host.enabledHint")}
              value={values.enabled}
              onValueChange={toggleGlobalEnabled}
              disabled={settings.saving}
            />
          </Pressable>
          <SettingsSelect
            label={t("settings.host.policyLabel")}
            hint={t("settings.host.policyHint")}
            value={values.workflowPolicy}
            options={getWorkflowPolicyOptions(values.workflowPolicy, t) as any}
            disabled={settings.saving}
            onValueChange={changePolicy}
          />
          <SettingsSelect
            label={t("settings.host.repairLabel")}
            hint={t("settings.host.repairHint")}
            value={String(values.maxAutomaticRepairCycles ?? 2)}
            options={repairCycleOptions as any}
            disabled={settings.saving}
            onValueChange={changeMaxRepairCycles}
          />
          <SettingsInput
            label={t("settings.host.baseBranchLabel")}
            hint={t("settings.host.baseBranchHint")}
            initialValue={values.defaultBaseBranch || ""}
            disabled={settings.saving}
            onChangeText={(val: string) => {
              void settings.save(
                {
                  ...values,
                  defaultBaseBranch: val.trim() || undefined,
                },
                settings.revision,
              );
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.identity")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.host.identityLabel")}
            hint={t("settings.host.identityHint")}
            value={values.giteaIdentityId || ""}
            options={buildGiteaIdentityOptions(identities, values.giteaIdentityId, false, t)}
            disabled={settings.saving}
            onValueChange={(val: string) => {
              void Promise.resolve(
                settings.save({ ...values, giteaIdentityId: val || undefined }, settings.revision),
              ).then(() => {
                void refreshDiagnostics();
              });
            }}
          />
          <SettingsSwitch
            label={t("settings.host.preferAssigneeLabel")}
            hint={t("settings.host.preferAssigneeHint")}
            value={values.preferIssueAssignee ?? true}
            disabled={settings.saving}
            onValueChange={(preferIssueAssignee: boolean) => {
              void Promise.resolve(
                settings.save({ ...values, preferIssueAssignee }, settings.revision),
              ).then(() => {
                void refreshDiagnostics();
              });
            }}
          />
          <SettingsAction
            label={t("settings.host.syncLabel")}
            hint={formatIdentityRosterHint(identities, teamCollabStatus, t)}
            actionLabel={
              syncingIdentities ? t("settings.host.syncingAction") : t("settings.host.syncAction")
            }
            disabled={settings.saving || syncingIdentities}
            onPress={() => void handleSyncIdentities()}
          />
          {syncError ? <Text style={{ color: theme.colors.statusDanger }}>{syncError}</Text> : null}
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

      <SettingsSection title={t("settings.sections.agentModel")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.harness.modeLabel")}
            value={values.harnessMode || "auto"}
            options={
              [
                { label: t("settings.harness.modes.auto"), value: "auto" },
                { label: t("settings.harness.modes.providerLocked"), value: "provider_locked" },
                { label: t("settings.harness.modes.disabled"), value: "disabled" },
              ] as any
            }
            disabled={settings.saving}
            onValueChange={(harnessMode: string) =>
              void settings.save(
                { ...values, harnessMode: harnessMode as GiteaHostSettings["harnessMode"] },
                settings.revision,
              )
            }
          />
          {harnessStatus ? (
            <SettingsRow
              label={t("settings.harness.statusLabel")}
              hint={formatHarnessStatusHint(harnessStatus, t)}
            />
          ) : null}
          <SettingsSelect
            label={t("settings.host.providerLabel")}
            hint={t("settings.host.providerHint")}
            value={values.agentProvider || "claude"}
            options={
              [
                { label: t("settings.host.providerClaudeRecommended"), value: "claude" },
                { label: "Codex", value: "codex" },
                { label: "Google Antigravity", value: "antigravity" },
                { label: "OpenCode", value: "opencode" },
                { label: "Pi", value: "pi" },
              ] as any
            }
            disabled={settings.saving}
            onValueChange={(agentProvider) => {
              const currentMode = values.agentChangeMode || "auto";
              let nextMode = currentMode;
              if (agentProvider === "claude" && currentMode === "full-access") {
                nextMode = "bypassPermissions";
              } else if (
                (agentProvider === "codex" || agentProvider === "pi") &&
                (currentMode === "bypassPermissions" || currentMode === "acceptEdits")
              ) {
                nextMode = "full-access";
              }
              void settings.save(
                { ...values, agentProvider, agentChangeMode: nextMode },
                settings.revision,
              );
            }}
          />
          <SettingsInput
            label={t("settings.host.modelLabel")}
            hint={t("settings.host.modelHint")}
            initialValue={values.agentModel || ""}
            disabled={settings.saving}
            onChangeText={(agentModel) =>
              settings.save({ ...values, agentModel }, settings.revision)
            }
          />
          <SettingsSelect
            label={t("settings.host.changeModeLabel")}
            hint={t("settings.host.changeModeHint")}
            value={values.agentChangeMode || "auto"}
            options={getAgentChangeModeOptions(values.agentProvider, false, t) as any}
            disabled={settings.saving}
            onValueChange={(agentChangeMode: string) =>
              settings.save({ ...values, agentChangeMode }, settings.revision)
            }
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.customPrompts")}>
        <SettingsCard>
          <SettingsRow
            label={t("settings.host.variablesLabel")}
            hint={PROMPT_PLACEHOLDERS.map((p) => `{{${p.key}}}`).join(", ")}
          />
          <PromptEditorField
            label={t("settings.host.autoPromptLabel")}
            hint={t("settings.host.autoPromptHint")}
            value={values.agentAutoPrompt ?? ""}
            actionLabel={t("settings.host.autoPromptAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.host.promptPlaceholder")}
            onAction={() => {
              void settings.save(
                { ...values, agentAutoPrompt: DEFAULT_AGENT_AUTO_PROMPT },
                settings.revision,
              );
            }}
            onChangeText={(agentAutoPrompt) => {
              void settings.save(
                { ...values, agentAutoPrompt: agentAutoPrompt || undefined },
                settings.revision,
              );
            }}
          />
          <PromptEditorField
            label={t("settings.host.planPromptLabel")}
            hint={t("settings.host.planPromptHint")}
            value={values.agentPlanPrompt ?? ""}
            actionLabel={t("settings.host.planPromptAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.host.promptPlaceholder")}
            onAction={() => {
              void settings.save(
                { ...values, agentPlanPrompt: DEFAULT_AGENT_PLAN_PROMPT },
                settings.revision,
              );
            }}
            onChangeText={(agentPlanPrompt) => {
              void settings.save(
                { ...values, agentPlanPrompt: agentPlanPrompt || undefined },
                settings.revision,
              );
            }}
          />
          <PromptEditorField
            label={t("settings.host.reviewPromptLabel")}
            hint={t("settings.host.reviewPromptHint")}
            value={values.agentReviewPrompt ?? ""}
            actionLabel={t("settings.host.reviewPromptAction")}
            disabled={settings.saving}
            theme={theme}
            placeholder={t("settings.host.promptPlaceholder")}
            onAction={() => {
              void settings.save(
                { ...values, agentReviewPrompt: DEFAULT_AGENT_REVIEW_PROMPT },
                settings.revision,
              );
            }}
            onChangeText={(agentReviewPrompt) => {
              void settings.save(
                { ...values, agentReviewPrompt: agentReviewPrompt || undefined },
                settings.revision,
              );
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.scheduling")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.host.pollIntervalLabel")}
            value={String(values.pollIntervalSeconds)}
            options={intervalOptions as any}
            disabled={settings.saving}
            onValueChange={changeInterval}
          />
          <SettingsSelect
            label={t("settings.host.retentionLabel")}
            value={String(values.evidenceRetentionDays)}
            options={retentionOptions as any}
            disabled={settings.saving}
            onValueChange={changeRetention}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.sections.discoveredProjects")}>
        <SettingsCard>
          {diagnostics.length === 0 ? (
            <SettingsRow label={t("settings.host.noProjectsLabel")}>
              <Text style={mutedColor}>{t("settings.host.noProjectsHint")}</Text>
            </SettingsRow>
          ) : (
            diagnostics.map((proj) => {
              const authorized = values.projects[proj.projectId]?.enabled ?? false;
              const statusText = formatProjectDiagnosticHint(proj, t);

              return (
                <SettingsRow
                  key={proj.projectId}
                  label={proj.projectName || proj.projectId}
                  hint={statusText}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <SettingsSwitch
                      label=""
                      value={authorized}
                      disabled={settings.saving || proj.connectionStatus !== "connected"}
                      onValueChange={() => toggleProject(proj.projectId, authorized)}
                    />
                    <SettingsAction
                      label=""
                      actionLabel={t("settings.host.detailsAction")}
                      onPress={() => setSelectedProjectId(proj.projectId)}
                    />
                  </View>
                </SettingsRow>
              );
            })
          )}
        </SettingsCard>
      </SettingsSection>

      <Modal
        title={pendingConfirm?.title ?? t("settings.confirm.defaultTitle")}
        open={Boolean(pendingConfirm)}
        onOpenChange={(open) => {
          if (!open && !confirming) setPendingConfirm(null);
        }}
      >
        <Modal.Content>
          <Text style={[textColor, { fontSize: 13, lineHeight: 20 }]}>
            {pendingConfirm?.message}
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              disabled={confirming}
              onPress={() => setPendingConfirm(null)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 6,
                backgroundColor: theme.colors.surface2,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={[mutedColor, { fontSize: 13, fontWeight: "500" }]}>
                {t("settings.confirm.cancel")}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={confirming}
              onPress={() => {
                if (confirming || !pendingConfirm) return;
                const action = pendingConfirm.onConfirm;
                setConfirming(true);
                void Promise.resolve(action()).finally(() => {
                  setConfirming(false);
                  setPendingConfirm(null);
                });
              }}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 6,
                backgroundColor: theme.colors.accent,
                opacity: confirming ? 0.6 : 1,
              }}
            >
              <Text
                style={{
                  color: theme.colors.accentForeground,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {confirming
                  ? t("settings.confirm.processing")
                  : (pendingConfirm?.confirmLabel ?? t("settings.confirm.confirm"))}
              </Text>
            </Pressable>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
