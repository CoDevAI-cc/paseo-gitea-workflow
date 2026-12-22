import { defineRpc, type PluginRpcContract } from "@getpaseo/plugin";
import type { ZodType } from "zod";

export const PASEO_DAEMON_PERMISSIONS = [
  "daemon.read",
  "daemon.manage",
  "tunnel.manage",
  "access.manage",
  "workspace.read",
  "workspace.write",
  "workspace.manage",
  "automation.manage",
  "hub.execute",
] as const;

export type PaseoDaemonPermission = (typeof PASEO_DAEMON_PERMISSIONS)[number];

export type PermittedRpcPermissions = readonly [PaseoDaemonPermission, ...PaseoDaemonPermission[]];

export interface PermittedRpcDefinition<InputSchema extends ZodType, OutputSchema extends ZodType> {
  readonly name: string;
  readonly input: InputSchema;
  readonly output: OutputSchema;
  readonly permissions: PermittedRpcPermissions;
}

export interface PermittedPluginRpcContract<
  InputSchema extends ZodType = ZodType,
  OutputSchema extends ZodType = ZodType,
> extends PluginRpcContract<InputSchema, OutputSchema> {
  readonly permissions: PermittedRpcPermissions;
}

export function definePermittedRpc<InputSchema extends ZodType, OutputSchema extends ZodType>(
  definition: PermittedRpcDefinition<InputSchema, OutputSchema>,
): PermittedPluginRpcContract<InputSchema, OutputSchema> {
  const permissions: PermittedRpcPermissions = [
    definition.permissions[0],
    ...definition.permissions.slice(1),
  ];
  const baseDef = {
    name: definition.name,
    input: definition.input,
    output: definition.output,
    permissions,
  };
  const contract = defineRpc(baseDef);
  return { ...contract, permissions };
}
