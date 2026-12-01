import { useSyncExternalStore } from "react";
import type { ZodType } from "zod";
import type { PluginTheme, SettingsDefinition } from "@getpaseo/plugin";
import type { SettingsState } from "@getpaseo/plugin/client";
import enMessages from "../client/locales/en.json";
import zhCNMessages from "../client/locales/zh-CN.json";
import {
  SHOWCASE_APPROVALS,
  SHOWCASE_DIAGNOSTICS,
  SHOWCASE_HARNESS_STATUS,
  SHOWCASE_IDENTITIES,
  SHOWCASE_RUN_DETAILS,
  SHOWCASE_RUNS,
  SHOWCASE_SETTINGS_OVERRIDES,
  SHOWCASE_TASKS,
  SHOWCASE_TEAM_COLLAB_STATUS,
  SHOWCASE_WORKSPACE,
} from "./showcase";

/**
 * Fictional-preview shim for `@getpaseo/plugin/client`. Type checking uses the
 * real host typings; at runtime Vite aliases this file so the showcase renders
 * the actual `client/` components against the fictional fixtures.
 */
export const theme: PluginTheme = {
  id: "paseo-dark-preview",
  name: "Paseo Dark",
  mode: "dark",
  colors: {
    surface0: "#14171f",
    surface1: "#1c202b",
    surface2: "#242936",
    surface3: "#2e3445",
    foreground: "#e7e9ef",
    foregroundMuted: "#9aa4b2",
    border: "#323846",
    primary: "#6366f1",
    primaryForeground: "#ffffff",
    accent: "#7dd3fc",
    accentForeground: "#0f172a",
    statusSuccess: "#34d399",
    statusWarning: "#fbbf24",
    statusDanger: "#f87171",
    statusInfo: "#38bdf8",
  },
} as unknown as PluginTheme;

interface MutableRun {
  status: string;
  pendingInteraction: Record<string, unknown> | null;
}

interface PreviewState {
  runs: Record<string, MutableRun>;
  approvals: Record<string, Array<Record<string, unknown>>>;
  settingsValues: Record<string, unknown>;
  version: number;
}

const state: PreviewState = {
  runs: Object.fromEntries(
    SHOWCASE_RUNS.map((run) => [
      run.runId,
      { status: run.status, pendingInteraction: run.pendingInteraction ?? null },
    ]),
  ),
  approvals: structuredClone(SHOWCASE_APPROVALS),
  settingsValues: {},
  version: 0,
};

const listeners = new Set<() => void>();

function emit() {
  state.version += 1;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function findStepAttempts(runId: string): Array<Record<string, unknown>> {
  const detail = SHOWCASE_RUN_DETAILS[runId];
  return (detail?.run.stepAttempts ?? []) as Array<Record<string, unknown>>;
}

function summarizeRun(runId: string) {
  const source = SHOWCASE_RUNS.find((run) => run.runId === runId);
  if (!source) return null;
  const mutable = state.runs[runId];
  return {
    ...source,
    status: mutable?.status ?? source.status,
    pendingInteraction: mutable?.pendingInteraction ?? null,
  };
}

async function respondToContract(contractName: string, input: Record<string, unknown>) {
  switch (contractName) {
    case "workflow.run.list": {
      const runs = SHOWCASE_RUNS.map((run) => summarizeRun(run.runId)).filter(Boolean);
      return { runs, error: null };
    }
    case "workflow.run.inspect": {
      const runId = String(input.runId ?? "");
      const detail = SHOWCASE_RUN_DETAILS[runId];
      if (!detail) return { runId, run: null, error: null };
      const mutable = state.runs[runId];
      return {
        runId,
        run: {
          ...detail.run,
          status: mutable?.status ?? detail.run.status,
          pendingInteraction: mutable?.pendingInteraction ?? null,
        },
        error: null,
      };
    }
    case "workflow.approval.list": {
      const runId = String(input.runId ?? "");
      return { runId, approvals: state.approvals[runId] ?? [], error: null };
    }
    case "workflow.approval.approve": {
      const runId = String(input.runId ?? "");
      const approvalId = String(input.approvalId ?? "");
      const approval = (state.approvals[runId] ?? []).find(
        (a) => (a as { approvalId?: string }).approvalId === approvalId,
      );
      if (approval) {
        (approval as { status: string }).status = "approved";
        (approval as { decidedAt: string | null }).decidedAt = new Date().toISOString();
      }
      const runId2 = runId;
      const mutable = state.runs[runId2];
      if (mutable && mutable.status === "waiting_approval") {
        mutable.status = "running";
      }
      emit();
      return { runId, approval: approval ?? null, run: summarizeRun(runId), error: null };
    }
    case "workflow.approval.deny": {
      const runId = String(input.runId ?? "");
      const approvalId = String(input.approvalId ?? "");
      const approval = (state.approvals[runId] ?? []).find(
        (a) => (a as { approvalId?: string }).approvalId === approvalId,
      );
      if (approval) {
        (approval as { status: string }).status = "denied";
        (approval as { decidedAt: string | null }).decidedAt = new Date().toISOString();
        (approval as { reason: string | null }).reason =
          (input.reason as string | undefined) ?? null;
      }
      emit();
      return { runId, approval: approval ?? null, run: summarizeRun(runId), error: null };
    }
    case "workflow.run.cancel": {
      const runId = String(input.runId ?? "");
      if (state.runs[runId]) {
        state.runs[runId].status = "cancelled";
        emit();
      }
      return { runId, run: summarizeRun(runId), error: null };
    }
    case "workflow.run.resume": {
      const runId = String(input.runId ?? "");
      if (state.runs[runId]) {
        state.runs[runId].status = "running";
        emit();
      }
      return { runId, run: summarizeRun(runId), error: null };
    }
    case "workflow.run.retry": {
      const runId = String(input.runId ?? "");
      const stepId = String(input.stepId ?? "");
      const step = findStepAttempts(runId).find(
        (attempt) => (attempt as { stepId?: string }).stepId === stepId,
      );
      if (step) {
        (step as { status: string }).status = "running";
        (step as { failureReason: string | null }).failureReason = null;
      }
      if (state.runs[runId]) {
        state.runs[runId].status = "running";
      }
      emit();
      return { runId, run: summarizeRun(runId), error: null };
    }
    case "workflow.interaction.respond": {
      const runId = String(input.runId ?? "");
      if (state.runs[runId]?.pendingInteraction) {
        state.runs[runId].pendingInteraction = null;
      }
      if (state.runs[runId]) {
        state.runs[runId].status = "running";
      }
      emit();
      return { runId, interaction: null, error: null };
    }
    case "gitea.tasks.list":
      return { tasks: SHOWCASE_TASKS };
    case "gitea.diagnostics.list":
      return {
        diagnostics: SHOWCASE_DIAGNOSTICS,
        identities: SHOWCASE_IDENTITIES,
        teamCollabStatus: SHOWCASE_TEAM_COLLAB_STATUS,
        harnessStatus: SHOWCASE_HARNESS_STATUS,
      };
    case "gitea.identities.sync":
      return { syncedCount: SHOWCASE_IDENTITIES.length, identities: SHOWCASE_IDENTITIES };
    default:
      return {};
  }
}

const rpcHandlerCache = new Map<string, (input?: unknown) => Promise<unknown>>();

export function useRpc(contract: { name: string }): (input?: unknown) => Promise<unknown> {
  const existing = rpcHandlerCache.get(contract.name);
  if (existing) {
    return existing;
  }
  const handler = async (input?: unknown) =>
    respondToContract(contract.name, (input ?? {}) as Record<string, unknown>);
  rpcHandlerCache.set(contract.name, handler);
  return handler;
}

export function useSettings<Schema extends ZodType>(
  definition: SettingsDefinition<Schema>,
): SettingsState<Schema> {
  useSyncExternalStore(subscribe, () => state.version);
  const id = definition.id;
  const parsed = definition.schema.parse(state.settingsValues[id] ?? SHOWCASE_SETTINGS_OVERRIDES);
  return {
    status: "ready",
    revision: "1",
    values: parsed,
    saving: false,
    saveError: null,
    save: async (nextValues: unknown) => {
      state.settingsValues[id] = nextValues;
      emit();
      return true;
    },
    reload: async () => {},
    reset: async () => true,
  } as SettingsState<Schema>;
}

export function useWorkspace<T>(id: string, selector: (ws: typeof SHOWCASE_WORKSPACE) => T): T {
  useSyncExternalStore(subscribe, () => state.version);
  const workspace = id === SHOWCASE_WORKSPACE.id ? SHOWCASE_WORKSPACE : SHOWCASE_WORKSPACE;
  return selector(workspace);
}

export function defineTranslations<T extends { resources: Record<string, unknown> }>(config: T) {
  return {
    ...config,
    message(key: string, params?: Record<string, string | number>) {
      return lookupTranslation(
        (config.resources[getLang()] ?? config.resources.en ?? {}) as Record<string, unknown>,
        key,
        params,
      );
    },
  };
}

function getLang(): "en" | "zh-CN" {
  const win = Reflect.get(globalThis, "window") as { location?: { search?: string } } | undefined;
  const search = win?.location?.search;
  if (search) {
    const lang = new URLSearchParams(search).get("lang");
    if (lang === "zh-CN") return "zh-CN";
  }
  return "en";
}

function lookupTranslation(
  dict: Record<string, unknown>,
  key: string,
  params?: Record<string, string | number>,
): string {
  const parts = key.split(".");
  let cursor: unknown = dict;
  for (const part of parts) {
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

const translationByLocale = {
  en: {
    t: (key: string, params?: Record<string, string | number>) =>
      lookupTranslation(enMessages as Record<string, unknown>, key, params),
    locale: "en" as const,
  },
  "zh-CN": {
    t: (key: string, params?: Record<string, string | number>) =>
      lookupTranslation(zhCNMessages as Record<string, unknown>, key, params),
    locale: "zh-CN" as const,
  },
};

export function useTranslation(_bundle?: unknown) {
  return translationByLocale[getLang()];
}
