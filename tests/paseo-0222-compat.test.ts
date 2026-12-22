import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import contribute from "../index.server.js";
import { WorkflowStepJobRunner } from "../server/step-job-runner.js";
import * as contracts from "../shared/contracts.js";
import { PASEO_DAEMON_PERMISSIONS, type PaseoDaemonPermission } from "../shared/rpc-permissions.js";
import * as settingsModule from "../shared/settings.js";
import * as workflowContracts from "../shared/workflow-rpc-contracts.js";
import * as workflowTypes from "../shared/workflow-types.js";

const EXPECTED_PASEO_PERMISSIONS: readonly PaseoDaemonPermission[] = [
  "daemon.read",
  "daemon.manage",
  "tunnel.manage",
  "access.manage",
  "workspace.read",
  "workspace.write",
  "workspace.manage",
  "automation.manage",
  "hub.execute",
];

const EXPECTED_RPC_PERMISSIONS: Record<string, readonly PaseoDaemonPermission[]> = {
  "gitea.poller.bootstrap": ["daemon.read", "workspace.read"],
  "gitea.tasks.list": ["workspace.read"],
  "gitea.tasks.get": ["workspace.read"],
  "gitea.diagnostics.list": ["workspace.read"],
  "workflow.definition.list": ["workspace.read"],
  "workflow.definition.inspect": ["workspace.read"],
  "workflow.run.list": ["workspace.read"],
  "workflow.run.inspect": ["workspace.read"],
  "workflow.approval.list": ["workspace.read"],
  "workflow.artifact.list": ["workspace.read"],
  "workflow.artifact.get": ["workspace.read"],
  "workflow.step.poll": ["workspace.read"],
  "gitea.tasks.approve": ["workspace.write"],
  "gitea.tasks.reject": ["workspace.write"],
  "workflow.run.create": ["workspace.write"],
  "workflow.run.cancel": ["workspace.write"],
  "workflow.run.retry": ["workspace.write"],
  "workflow.run.resume": ["workspace.write"],
  "workflow.approval.approve": ["workspace.write"],
  "workflow.approval.deny": ["workspace.write"],
  "workflow.interaction.respond": ["workspace.write"],
  "workflow.step.dispatch": ["workspace.write"],
  "gitea.identities.sync": ["daemon.manage"],
  "gitea.evidence.prune": ["daemon.manage"],
  "workflow.registry.register": ["daemon.manage"],
};

const RPC_NAME_RE = /^[a-z][a-z0-9._-]*$/;

type RpcHandler = (input: unknown, ctx: unknown) => Promise<unknown> | unknown;

function createMockPaseo() {
  return {
    projects: { list: vi.fn().mockResolvedValue({ projects: [] }) },
    workspaces: {
      list: vi.fn().mockResolvedValue({ entries: [] }),
      ref: vi.fn().mockReturnValue({ current: () => null }),
    },
  };
}

function createMockServer(servicePaseo?: ReturnType<typeof createMockPaseo>) {
  const handlers = new Map<string, RpcHandler>();
  const base = {
    registerSettings: vi.fn().mockReturnValue({
      read: vi.fn().mockResolvedValue({
        status: "ready",
        revision: "rev-1",
        values: settingsModule.giteaSettingsDefinition.schema.parse({ enabled: true }),
      }),
      subscribe: vi.fn(() => () => {}),
    }),
    handle: vi.fn((contract: { name: string }, handler: RpcHandler) => {
      handlers.set(contract.name, handler);
    }),
    addHook: vi.fn(() => () => {}),
  };
  const server = servicePaseo ? { ...base, paseo: servicePaseo } : base;
  return {
    server: server as unknown as PluginServerContext,
    handlers,
  };
}

describe("Paseo 0.22.1 / 0.22.2 compatibility", () => {
  const previousPaseoHome = process.env.PASEO_HOME;
  let tempHome: string;

  beforeEach(() => {
    tempHome = mkdtempSync(path.join(tmpdir(), "paseo-gw-0222-compat-"));
    process.env.PASEO_HOME = tempHome;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (previousPaseoHome !== undefined) {
      process.env.PASEO_HOME = previousPaseoHome;
    } else {
      delete process.env.PASEO_HOME;
    }
    rmSync(tempHome, { recursive: true, force: true });
  });

  it("defines the exact 9 Paseo daemon permissions and annotates all 25 exported RPC contracts", () => {
    expect(PASEO_DAEMON_PERMISSIONS).toEqual(EXPECTED_PASEO_PERMISSIONS);
    const allowedPermissions = new Set<string>(PASEO_DAEMON_PERMISSIONS);

    const exportedRpcs = [contracts, workflowContracts, workflowTypes]
      .flatMap((mod) => Object.entries(mod))
      .filter(([key, value]) => key.endsWith("Rpc") && value !== null && typeof value === "object")
      .map(
        ([, value]) =>
          value as {
            name: string;
            input: unknown;
            output: unknown;
            permissions?: unknown;
          },
      );

    expect(exportedRpcs).toHaveLength(25);
    expect(Object.keys(EXPECTED_RPC_PERMISSIONS)).toHaveLength(25);

    const seenNames = new Set<string>();
    for (const rpc of exportedRpcs) {
      expect(rpc.name).toMatch(RPC_NAME_RE);
      expect(seenNames.has(rpc.name)).toBe(false);
      seenNames.add(rpc.name);
      expect(rpc.input).toBeDefined();
      expect(rpc.output).toBeDefined();
      expect(Array.isArray(rpc.permissions)).toBe(true);

      const permissions = rpc.permissions as string[];
      expect(permissions.length).toBeGreaterThan(0);
      expect(new Set(permissions).size).toBe(permissions.length);
      for (const permission of permissions) {
        expect(allowedPermissions.has(permission)).toBe(true);
      }
      expect(permissions).toEqual(EXPECTED_RPC_PERMISSIONS[rpc.name]);
    }
  });

  it("pins server.paseo when present and ignores short-lived bootstrapPollerRpc context.paseo", async () => {
    const servicePaseo = createMockPaseo();
    const ephemeralBootstrapPaseo = createMockPaseo();
    const { server, handlers } = createMockServer(servicePaseo);

    const cleanup = contribute(server);
    try {
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(servicePaseo.projects.list).not.toHaveBeenCalled();

      const bootstrapHandler = handlers.get("gitea.poller.bootstrap")!;
      const res = (await bootstrapHandler({}, { paseo: ephemeralBootstrapPaseo })) as {
        started: boolean;
      };
      expect(res.started).toBe(true);

      await vi.waitFor(() => expect(servicePaseo.projects.list).toHaveBeenCalled());
      expect(ephemeralBootstrapPaseo.projects.list).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("keeps server.paseo pinned when listTasksRpc runs with a short-lived context.paseo", async () => {
    const servicePaseo = createMockPaseo();
    const ephemeralRpcPaseo = createMockPaseo();
    const { server, handlers } = createMockServer(servicePaseo);

    const cleanup = contribute(server);
    try {
      const listTasksHandler = handlers.get("gitea.tasks.list")!;
      const res = (await listTasksHandler({}, { paseo: ephemeralRpcPaseo })) as {
        tasks: unknown[];
      };
      expect(res.tasks).toEqual([]);

      await vi.waitFor(() => expect(servicePaseo.projects.list).toHaveBeenCalled());
      expect(ephemeralRpcPaseo.projects.list).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("passes server.paseo to stepJobRunner.dispatch on workflowStepDispatchRpc", async () => {
    const servicePaseo = createMockPaseo();
    const ephemeralDispatchPaseo = createMockPaseo();
    const dispatchSpy = vi
      .spyOn(WorkflowStepJobRunner.prototype, "dispatch")
      .mockResolvedValue({ status: "succeeded", output: {} });
    const { server, handlers } = createMockServer(servicePaseo);

    const cleanup = contribute(server);
    try {
      const dispatchHandler = handlers.get("workflow.step.dispatch")!;
      const payload = {
        adapterType: "gitea.issue.fetch",
        input: {},
        run: {
          projectId: "proj-1",
          workspaceId: "ws-1",
          runId: "run-1",
        },
      };

      const res = await dispatchHandler(payload, { paseo: ephemeralDispatchPaseo });
      expect(res).toEqual({ status: "succeeded", output: {} });
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(dispatchSpy.mock.calls[0]?.[1].paseo).toBe(servicePaseo);
    } finally {
      cleanup();
    }
  });

  it("falls back to context.paseo when server.paseo is absent (Paseo 0.22.1)", async () => {
    const fallbackPollerPaseo = createMockPaseo();
    const fallbackDispatchPaseo = createMockPaseo();
    const dispatchSpy = vi
      .spyOn(WorkflowStepJobRunner.prototype, "dispatch")
      .mockResolvedValue({ status: "succeeded", output: {} });
    const { server, handlers } = createMockServer();

    const cleanup = contribute(server);
    try {
      const bootstrapHandler = handlers.get("gitea.poller.bootstrap")!;
      const bootstrapRes = (await bootstrapHandler({}, { paseo: fallbackPollerPaseo })) as {
        started: boolean;
      };
      expect(bootstrapRes.started).toBe(true);
      await vi.waitFor(() => expect(fallbackPollerPaseo.projects.list).toHaveBeenCalled());

      const dispatchHandler = handlers.get("workflow.step.dispatch")!;
      const payload = {
        adapterType: "gitea.issue.fetch",
        input: {},
        run: {
          projectId: "proj-1",
          workspaceId: "ws-1",
          runId: "run-1",
        },
      };

      const dispatchRes = await dispatchHandler(payload, { paseo: fallbackDispatchPaseo });
      expect(dispatchRes).toEqual({ status: "succeeded", output: {} });
      expect(dispatchSpy).toHaveBeenCalledTimes(1);
      expect(dispatchSpy.mock.calls[0]?.[1].paseo).toBe(fallbackDispatchPaseo);
    } finally {
      cleanup();
    }
  });
});
