import { describe, expect, it } from "vitest";
import en from "../client/locales/en.json";
import zhCN from "../client/locales/zh-CN.json";
import { messages } from "../client/messages.js";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[next] = v;
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, next));
    }
  }
  return out;
}

function extractPlaceholders(text: string): string[] {
  const matches = text.match(/\{\{([^}]+)\}\}/g) ?? [];
  return matches.map((m) => m.slice(2, -2).trim()).sort();
}

describe("client locales parity", () => {
  it("keeps identical keys and interpolation variables across en and zh-CN", () => {
    const enFlat = flattenKeys(en as Record<string, unknown>);
    const zhFlat = flattenKeys(zhCN as Record<string, unknown>);

    const enKeys = Object.keys(enFlat).sort();
    const zhKeys = Object.keys(zhFlat).sort();

    expect(zhKeys).toEqual(enKeys);

    for (const key of enKeys) {
      expect(enFlat[key].trim().length, `empty en value for ${key}`).toBeGreaterThan(0);
      expect(zhFlat[key].trim().length, `empty zh-CN value for ${key}`).toBeGreaterThan(0);
      expect(extractPlaceholders(zhFlat[key]), `placeholder mismatch for ${key}`).toEqual(
        extractPlaceholders(enFlat[key]),
      );
    }
  });

  it("builds a valid PluginTranslations bundle with both locales", () => {
    expect(messages.resources.en).toBeDefined();
    expect(messages.resources["zh-CN"]).toBeDefined();
    expect(messages.message("plugin.openWorkbench")).toBeDefined();
  });
});
