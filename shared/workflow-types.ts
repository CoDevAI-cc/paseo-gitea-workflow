import { z } from "zod";
import { definePermittedRpc } from "./rpc-permissions.js";

export const workflowStepDispatchRpc = definePermittedRpc({
  name: "workflow.step.dispatch",
  permissions: ["workspace.write"],
  input: z.object({
    adapterType: z.string().min(1),
    input: z.record(z.string(), z.unknown()),
    run: z.looseObject({
      projectId: z.string(),
      workspaceId: z.string(),
      runId: z.string(),
      workspaceRoot: z.string().optional(),
      runInput: z.record(z.string(), z.unknown()).optional(),
      stepOutputs: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
    }),
  }),
  output: z.object({
    status: z.enum(["running", "succeeded", "failed"]),
    jobId: z.string().optional(),
    output: z.record(z.string(), z.unknown()).optional(),
    error: z.string().optional(),
  }),
});

export const workflowStepPollRpc = definePermittedRpc({
  name: "workflow.step.poll",
  permissions: ["workspace.read"],
  input: z.object({
    jobId: z.string().min(1),
  }),
  output: z.object({
    status: z.enum(["running", "succeeded", "failed"]),
    output: z.record(z.string(), z.unknown()).optional(),
    error: z.string().optional(),
  }),
});
