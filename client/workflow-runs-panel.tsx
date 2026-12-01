import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  useRpc,
  useTranslation,
  useWorkspace,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { messages, type GiteaWorkflowTranslateFn } from "./messages.js";
import {
  workflowApprovalApproveRpc,
  workflowApprovalDenyRpc,
  workflowApprovalListRpc,
  workflowInteractionRespondRpc,
  workflowRunCancelRpc,
  workflowRunInspectRpc,
  workflowRunListRpc,
  workflowRunResumeRpc,
  workflowRunRetryRpc,
} from "../shared/workflow-rpc-contracts.js";
import type { WorkflowHarnessExecutionInfo } from "../shared/types.js";
import {
  sortWorkflowRuns,
  type WorkflowRunItemDetail,
  type WorkflowRunItemSummary,
} from "./run-list-model.js";

function formatStepHarnessBadge(
  harness: WorkflowHarnessExecutionInfo,
  t: GiteaWorkflowTranslateFn,
): string {
  const providerWithModel = harness.model
    ? `${harness.provider}/${harness.model}`
    : harness.provider;
  if (harness.enabled) {
    return `${harness.role} · ${harness.tier} · ${providerWithModel}`;
  }
  return t("workflowRuns.staticHarnessBadge", { providerWithModel });
}

function statusColor(status: string, theme: PluginTheme): string {
  if (status === "succeeded") return theme.colors.statusSuccess;
  if (status === "failed" || status === "cancelled") return theme.colors.statusDanger;
  if (status === "waiting_approval" || status === "running") return theme.colors.statusWarning;
  return theme.colors.foregroundMuted;
}

function formatStatusLabel(status: string, t: GiteaWorkflowTranslateFn): string {
  switch (status) {
    case "queued":
      return t("workflowRuns.status.queued");
    case "pending":
      return t("workflowRuns.status.pending");
    case "running":
      return t("workflowRuns.status.running");
    case "waiting_approval":
      return t("workflowRuns.status.waiting_approval");
    case "blocked":
      return t("workflowRuns.status.blocked");
    case "succeeded":
      return t("workflowRuns.status.succeeded");
    case "failed":
      return t("workflowRuns.status.failed");
    case "cancelled":
      return t("workflowRuns.status.cancelled");
    case "skipped":
      return t("workflowRuns.status.skipped");
    case "unknown":
      return t("workflowRuns.status.unknown");
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export function WorkflowRunsPanelView({
  workspaceId,
  theme,
  layout,
  navigation,
}: PluginWorkspacePanelProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const workspace = useWorkspace(workspaceId, (ws) => ({ projectId: ws.projectId }));
  const projectId = workspace?.projectId ?? null;

  const [rawRuns, setRawRuns] = useState<WorkflowRunItemSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState(null as string | null);
  const [remoteDetail, setRemoteDetail] = useState<WorkflowRunItemDetail | null>(null);
  const [approvals, setApprovals] = useState<
    Array<{ approvalId: string; stepId: string; status: string }>
  >([]);
  const [interactionDraft, setInteractionDraft] = useState("");
  const [isPending, setIsPending] = useState(false);

  const runList = useRpc(workflowRunListRpc);
  const runInspect = useRpc(workflowRunInspectRpc);
  const runCancel = useRpc(workflowRunCancelRpc);
  const runResume = useRpc(workflowRunResumeRpc);
  const runRetry = useRpc(workflowRunRetryRpc);
  const approvalList = useRpc(workflowApprovalListRpc);
  const approvalApprove = useRpc(workflowApprovalApproveRpc);
  const approvalDeny = useRpc(workflowApprovalDenyRpc);
  const interactionRespond = useRpc(workflowInteractionRespondRpc);

  const loadRuns = useCallback(async () => {
    if (!projectId) return;
    try {
      const res = await runList({ projectId, workspaceId });
      if (!res.error && res.runs) {
        setRawRuns(
          res.runs.map((r: any) => ({
            runId: r.runId,
            name: r.name,
            status: r.status,
            createdAt: r.createdAt,
          })),
        );
      }
    } catch {
      // Daemon might not have any workflow runs yet
    }
  }, [projectId, runList, workspaceId]);

  const loadDetail = useCallback(
    async (runId: string) => {
      if (!projectId) return;
      try {
        const res = await runInspect({ projectId, workspaceId, runId });
        if (res.run) {
          setRemoteDetail({
            runId: res.run.runId,
            name: res.run.name,
            status: res.run.status,
            pendingInteraction: res.run.pendingInteraction,
            stepAttempts: res.run.stepAttempts.map((s) => {
              const rawSummary = s.summary?.trim() || null;
              const singleLineSummary = rawSummary ? rawSummary.split(/\r?\n/)[0] : null;
              const existingDesc = (s as { description?: string | null }).description;
              return {
                ...s,
                agentId: s.agentId ?? null,
                summary: s.summary ?? null,
                harness: s.harness ?? null,
                description: existingDesc || singleLineSummary,
              };
            }),
          });
        }
        const appr = await approvalList({ projectId, workspaceId, runId });
        if (appr.approvals) {
          setApprovals(appr.approvals);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.inspectFailed"));
      }
    },
    [approvalList, projectId, runInspect, t, toast, workspaceId],
  );

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedRunId) {
      setRemoteDetail(null);
      setApprovals([]);
      return;
    }
    void loadDetail(selectedRunId);
  }, [loadDetail, selectedRunId]);

  const runs = useMemo(() => sortWorkflowRuns(rawRuns), [rawRuns]);

  const detail = selectedRunId ? remoteDetail : null;

  const handleCancelRun = async () => {
    if (!detail || !projectId) return;
    setIsPending(true);
    try {
      const res = await runCancel({
        projectId,
        workspaceId,
        runId: detail.runId,
      });
      if (res.error) throw new Error(res.error);
      toast.show(t("workflowRuns.toast.cancelled"), { variant: "success" });
      await loadRuns();
      await loadDetail(detail.runId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.cancelFailed"));
    } finally {
      setIsPending(false);
    }
  };

  const handleResumeRun = async () => {
    if (!detail || !projectId) return;
    setIsPending(true);
    try {
      const res = await runResume({
        projectId,
        workspaceId,
        runId: detail.runId,
      });
      if (res.error) throw new Error(res.error);
      toast.show(t("workflowRuns.toast.resumed"), { variant: "success" });
      await loadRuns();
      await loadDetail(detail.runId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.resumeFailed"));
    } finally {
      setIsPending(false);
    }
  };

  const handleStepDecision = async (stepId: string, approve: boolean) => {
    if (!detail || !projectId) return;
    const pending = approvals.find((a) => a.stepId === stepId && a.status === "pending");
    if (!pending) return;
    setIsPending(true);
    try {
      const res = approve
        ? await approvalApprove({
            projectId,
            workspaceId,
            runId: detail.runId,
            approvalId: pending.approvalId,
          })
        : await approvalDeny({
            projectId,
            workspaceId,
            runId: detail.runId,
            approvalId: pending.approvalId,
            reason: t("workflowRuns.denyReason"),
          });
      if (res.error) throw new Error(res.error);
      toast.show(
        approve ? t("workflowRuns.toast.stepApproved") : t("workflowRuns.toast.stepDenied"),
        { variant: "success" },
      );
      await loadRuns();
      await loadDetail(detail.runId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.approvalFailed"));
    } finally {
      setIsPending(false);
    }
  };

  const handleRetryStep = async (stepId: string) => {
    if (!detail || !projectId) return;
    setIsPending(true);
    try {
      const res = await runRetry({
        projectId,
        workspaceId,
        runId: detail.runId,
        stepId,
      });
      if (res.error) throw new Error(res.error);
      toast.show(t("workflowRuns.toast.stepRetried"), { variant: "success" });
      await loadRuns();
      await loadDetail(detail.runId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.retryFailed"));
    } finally {
      setIsPending(false);
    }
  };

  const handleRespondInteraction = async () => {
    if (!detail?.pendingInteraction || !interactionDraft.trim() || !projectId) return;
    setIsPending(true);
    try {
      const res = await interactionRespond({
        projectId,
        workspaceId,
        runId: detail.runId,
        interactionId: detail.pendingInteraction.id,
        answer: interactionDraft.trim(),
      });
      if (res.error) throw new Error(res.error);
      setInteractionDraft("");
      toast.show(t("workflowRuns.toast.interactionResumed"), { variant: "success" });
      await loadRuns();
      await loadDetail(detail.runId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workflowRuns.toast.interactionFailed"));
    } finally {
      setIsPending(false);
    }
  };

  const renderList = () => {
    if (runs.length === 0) {
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted, textAlign: "center" }}>
            {t("workflowRuns.emptyList")}
          </Text>
        </View>
      );
    }

    return (
      <ScrollView style={{ flex: 1 }}>
        {runs.map((run) => {
          const isSelected = selectedRunId === run.runId;
          const badgeColor = statusColor(run.status, theme);
          return (
            <Pressable
              key={run.runId}
              accessibilityRole="button"
              onPress={() => setSelectedRunId(run.runId)}
              style={{
                padding: 12,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
                backgroundColor: isSelected ? theme.colors.surface2 : "transparent",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 13,
                    fontWeight: "500",
                    color: theme.colors.foreground,
                    flexShrink: 1,
                  }}
                >
                  {run.name}
                </Text>
              </View>
              <Text style={{ fontSize: 11, fontWeight: "600", color: badgeColor }}>
                {formatStatusLabel(run.status, t)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  };

  const renderDetail = () => {
    if (!selectedRunId) {
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
            {t("workflowRuns.selectRun")}
          </Text>
        </View>
      );
    }

    if (!detail) {
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
            {t("workflowRuns.loadingRun")}
          </Text>
        </View>
      );
    }

    return (
      <View style={{ flex: 1, padding: 16, gap: 12 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: theme.colors.foreground }}>
            {detail.name}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: statusColor(detail.status, theme),
              }}
            >
              {formatStatusLabel(detail.status, t)}
            </Text>
            {detail.status === "running" || detail.status === "waiting_approval" ? (
              <Pressable
                accessibilityRole="button"
                disabled={isPending}
                onPress={() => void handleCancelRun()}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  backgroundColor: theme.colors.surface2,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <Text style={{ fontSize: 12, color: theme.colors.foreground }}>
                  {t("workflowRuns.cancelRun")}
                </Text>
              </Pressable>
            ) : null}
            {detail.status === "blocked" || detail.status === "cancelled" ? (
              <Pressable
                accessibilityRole="button"
                disabled={isPending}
                onPress={() => void handleResumeRun()}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  backgroundColor: theme.colors.accent,
                }}
              >
                <Text style={{ fontSize: 12, color: theme.colors.accentForeground }}>
                  {t("workflowRuns.resumeRun")}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {detail.pendingInteraction && detail.pendingInteraction.status === "pending" ? (
          <View
            style={{
              padding: 12,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.accent,
              backgroundColor: theme.colors.surface1,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.foreground }}>
              {t("workflowRuns.interactionRequested")}
            </Text>
            <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
              {detail.pendingInteraction.question ?? t("workflowRuns.interactionDefaultPrompt")}
            </Text>
            <TextInput
              value={interactionDraft}
              onChangeText={setInteractionDraft}
              placeholder={t("workflowRuns.interactionPlaceholder")}
              multiline
              style={{
                minHeight: 64,
                padding: 8,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface0,
                color: theme.colors.foreground,
                fontSize: 13,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <Pressable
                accessibilityRole="button"
                disabled={isPending || !interactionDraft.trim()}
                onPress={() => void handleRespondInteraction()}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 6,
                  backgroundColor: theme.colors.accent,
                  opacity: isPending || !interactionDraft.trim() ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12, color: theme.colors.accentForeground }}>
                  {t("workflowRuns.sendReply")}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <ScrollView
          style={{
            flex: 1,
            backgroundColor: theme.colors.surface1,
            padding: 12,
            borderRadius: 8,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: "700",
              color: theme.colors.foregroundMuted,
              textTransform: "uppercase",
              marginBottom: 10,
            }}
          >
            {t("workflowRuns.dagStepsHeader")}
          </Text>
          {detail.stepAttempts.map((step, index) => (
            <View
              key={`${step.stepId}-${step.attempt}`}
              style={{
                backgroundColor: theme.colors.surface0,
                borderWidth: 1,
                borderColor:
                  step.status === "waiting_approval" || step.status === "running"
                    ? theme.colors.accent
                    : theme.colors.border,
                borderRadius: 6,
                padding: 12,
                marginBottom: 8,
                marginLeft: index > 0 ? 12 : 0,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "500", color: theme.colors.foreground }}>
                  {t("workflowRuns.stepHeading", {
                    index: index + 1,
                    stepId: step.stepId,
                    attempt: step.attempt,
                  })}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    color: statusColor(step.status, theme),
                  }}
                >
                  {formatStatusLabel(step.status, t)}
                </Text>
              </View>

              {step.harness ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surface2,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                      {formatStepHarnessBadge(step.harness, t)}
                    </Text>
                  </View>
                  {step.harness.enabled && step.harness.lazyToolSlice ? (
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 4,
                        backgroundColor: theme.colors.surface2,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                        {step.harness.lazyToolSlice}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {step.description ? (
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 12, color: theme.colors.foregroundMuted }}
                >
                  {step.description}
                </Text>
              ) : null}
              {step.failureReason ? (
                <Text style={{ fontSize: 12, color: theme.colors.statusDanger }}>
                  {t("workflowRuns.stepReason", { reason: step.failureReason })}
                </Text>
              ) : null}

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 }}>
                {step.agentId && navigation?.openAgent ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => navigation.openAgent({ agentId: step.agentId! })}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surface2,
                    }}
                  >
                    <Text style={{ fontSize: 12, color: theme.colors.foreground }}>
                      {step.isSubagent
                        ? t("workflowRuns.viewSubagent")
                        : t("workflowRuns.viewChat")}
                    </Text>
                  </Pressable>
                ) : null}

                {step.status === "waiting_approval" ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isPending}
                      onPress={() => void handleStepDecision(step.stepId, true)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 4,
                        backgroundColor: theme.colors.accent,
                      }}
                    >
                      <Text style={{ fontSize: 12, color: theme.colors.accentForeground }}>
                        {t("workflowRuns.approve")}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isPending}
                      onPress={() => void handleStepDecision(step.stepId, false)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 4,
                        backgroundColor: theme.colors.statusDanger,
                      }}
                    >
                      <Text style={{ fontSize: 12, color: "#fff" }}>{t("workflowRuns.deny")}</Text>
                    </Pressable>
                  </>
                ) : null}

                {step.status === "failed" ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isPending}
                    onPress={() => void handleRetryStep(step.stepId)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 4,
                      backgroundColor: theme.colors.surface2,
                    }}
                  >
                    <Text style={{ fontSize: 12, color: theme.colors.foreground }}>
                      {t("workflowRuns.retryStep")}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="Workflow" size={17} color={theme.colors.accent} />
          <Text style={{ fontSize: 15, fontWeight: "600", color: theme.colors.foreground }}>
            {t("workflowRuns.title")}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadRuns()}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
          }}
        >
          <Icon name="RefreshCw" size={12} color={theme.colors.foregroundMuted} />
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {t("workflowRuns.refresh")}
          </Text>
        </Pressable>
      </View>

      {layout.compact ? (
        selectedRunId ? (
          <View style={{ flex: 1 }}>
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: theme.colors.border,
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => setSelectedRunId(null)}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={{ fontSize: 13, color: theme.colors.accent }}>
                  {t("workflowRuns.backToList")}
                </Text>
              </Pressable>
            </View>
            {renderDetail()}
          </View>
        ) : (
          renderList()
        )
      ) : (
        <View style={{ flex: 1, flexDirection: "row" }}>
          <View
            style={{
              width: 300,
              borderRightWidth: 1,
              borderRightColor: theme.colors.border,
            }}
          >
            {renderList()}
          </View>
          <View style={{ flex: 1 }}>{renderDetail()}</View>
        </View>
      )}
    </View>
  );
}
