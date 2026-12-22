import { z } from "zod";
import { definePermittedRpc } from "./rpc-permissions.js";
import {
  GiteaIdentitySummarySchema,
  GiteaProjectDiagnosticSchema,
  GiteaWorkflowTaskSchema,
} from "./types.js";

export const listTasksRpc = definePermittedRpc({
  name: "gitea.tasks.list",
  permissions: ["workspace.read"],
  input: z.object({
    projectId: z.string().optional(),
    workspaceId: z.string().optional(),
  }),
  output: z.object({
    tasks: z.array(GiteaWorkflowTaskSchema),
  }),
});

export const getTaskDetailRpc = definePermittedRpc({
  name: "gitea.tasks.get",
  permissions: ["workspace.read"],
  input: z.object({
    taskId: z.string(),
  }),
  output: z.object({
    task: GiteaWorkflowTaskSchema.nullable(),
  }),
});

export const approveTaskRpc = definePermittedRpc({
  name: "gitea.tasks.approve",
  permissions: ["workspace.write"],
  input: z.object({
    taskId: z.string(),
  }),
  output: z.object({
    ok: z.boolean(),
    prUrl: z.string().optional(),
    error: z.string().optional(),
  }),
});

export const rejectTaskRpc = definePermittedRpc({
  name: "gitea.tasks.reject",
  permissions: ["workspace.write"],
  input: z.object({
    taskId: z.string(),
    feedback: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const diagnoseProjectsRpc = definePermittedRpc({
  name: "gitea.diagnostics.list",
  permissions: ["workspace.read"],
  input: z.object({}),
  output: z.object({
    diagnostics: z.array(GiteaProjectDiagnosticSchema),
    identities: z.array(GiteaIdentitySummarySchema).optional(),
    teamCollabStatus: z
      .object({
        available: z.boolean(),
        membersCount: z.number().int().nonnegative(),
      })
      .optional(),
    harnessStatus: z
      .object({
        available: z.boolean(),
        enabled: z.boolean(),
        specialistsCount: z.number().int().nonnegative().optional(),
      })
      .optional(),
  }),
});

export const syncGiteaIdentitiesRpc = definePermittedRpc({
  name: "gitea.identities.sync",
  permissions: ["daemon.manage"],
  input: z.object({}),
  output: z.object({
    syncedCount: z.number().int().nonnegative(),
    identities: z.array(GiteaIdentitySummarySchema),
  }),
});

export const pruneEvidenceRpc = definePermittedRpc({
  name: "gitea.evidence.prune",
  permissions: ["daemon.manage"],
  input: z.object({
    olderThanDays: z.number().int().positive().optional(),
  }),
  output: z.object({
    prunedCount: z.number().int(),
    freedBytes: z.number().int(),
  }),
});

export const bootstrapPollerRpc = definePermittedRpc({
  name: "gitea.poller.bootstrap",
  permissions: ["daemon.read", "workspace.read"],
  input: z.object({}),
  output: z.object({
    started: z.boolean(),
  }),
});
