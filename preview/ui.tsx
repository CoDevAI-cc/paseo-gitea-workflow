import { createElement, type ReactNode } from "react";
import {
  Pressable,
  ScrollView as RNScrollView,
  Switch,
  Text,
  TextInput as RNTextInput,
  View,
} from "react-native";

/**
 * Fictional-preview shim for `@getpaseo/plugin/client/ui`. Mirrors the subset
 * of host UI primitives consumed by `client/`; icons fall back to inline
 * Lucide-style paths so the sandbox needs no host runtime.
 */
const PREVIEW_ICONS: Record<string, Array<[string, Record<string, unknown>]>> = {
  workflow: [
    ["rect", { width: 8, height: 8, x: 3, y: 3, rx: 2 }],
    ["path", { d: "M7 11v4a2 2 0 0 0 2 2h4" }],
    ["rect", { width: 8, height: 8, x: 13, y: 13, rx: 2 }],
  ],
  "refresh-cw": [
    ["path", { d: "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" }],
    ["path", { d: "M21 3v5h-5" }],
    ["path", { d: "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" }],
    ["path", { d: "M8 16H3v5" }],
  ],
};

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([a-zA-Z])([0-9]+)/g, "$1-$2")
    .toLowerCase();
}

export function Icon({
  name,
  size = 14,
  color = "currentColor",
}: {
  name?: string;
  size?: number;
  color?: string;
}) {
  const shapes = PREVIEW_ICONS[kebab(name ?? "")] ?? [["circle", { cx: 12, cy: 12, r: 3 }]];
  return createElement(
    "svg",
    {
      "aria-hidden": true,
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: color,
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      style: { flexShrink: 0, display: "block" },
    },
    ...shapes.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs })),
  );
}

export const ScrollView = RNScrollView;
export const TextInput = RNTextInput;

function ModalImpl({
  title,
  open,
  children,
}: {
  title?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}) {
  if (!open) return null;
  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(6, 8, 12, 0.6)",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <View
        style={{
          width: 420,
          maxWidth: "100%",
          borderRadius: 12,
          borderWidth: 1,
          borderColor: "#353b45",
          backgroundColor: "#23262d",
          padding: 16,
          gap: 12,
        }}
      >
        {title ? (
          <Text style={{ color: "#e7e9ef", fontSize: 15, fontWeight: "600" }}>{title}</Text>
        ) : null}
        {children}
      </View>
    </View>
  );
}

function ModalContent({ children }: { children?: ReactNode }) {
  return <View style={{ gap: 12 }}>{children}</View>;
}

export const Modal = ModalImpl as typeof ModalImpl & { Content: typeof ModalContent };
Modal.Content = ModalContent;

const PREVIEW_TOAST = Object.freeze({
  show: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
});

export function useToast() {
  return PREVIEW_TOAST;
}

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: "#a5acb9", fontSize: 12, fontWeight: "600" }}>{title}</Text>
      {children}
    </View>
  );
}

export function SettingsCard({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: "#353b45",
        borderRadius: 10,
        backgroundColor: "#23262d",
      }}
    >
      {children}
    </View>
  );
}

export function SettingsRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: "#e7e9ef", fontSize: 14 }}>{label}</Text>
        {hint ? <Text style={{ color: "#a5acb9", fontSize: 12 }}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function SettingsSwitch({
  label,
  hint,
  value,
  disabled,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <Switch value={value} disabled={disabled} onValueChange={onValueChange} />
    </SettingsRow>
  );
}

function Select({
  value,
  options,
  disabled,
  onValueChange,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onValueChange: (val: string) => void;
}) {
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        const idx = options.findIndex((o) => o.value === value);
        const next = options[(idx + 1) % Math.max(1, options.length)];
        if (next) onValueChange(next.value);
      }}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "#353b45",
        backgroundColor: "#23262d",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: "#e7e9ef", fontSize: 13 }}>{current}</Text>
    </Pressable>
  );
}

export function SettingsSelect({
  label,
  hint,
  value,
  options,
  disabled,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onValueChange: (val: string) => void;
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <Select value={value} options={options} disabled={disabled} onValueChange={onValueChange} />
    </SettingsRow>
  );
}

export function SettingsInput({
  label,
  hint,
  initialValue,
  placeholder,
  disabled,
  onChangeText,
}: {
  label: string;
  hint?: string;
  initialValue?: string;
  placeholder?: string;
  disabled?: boolean;
  onChangeText: (val: string) => void;
}) {
  return (
    <View style={{ gap: 6, padding: 14 }}>
      <Text style={{ color: "#e7e9ef", fontSize: 14 }}>{label}</Text>
      {hint ? <Text style={{ color: "#a5acb9", fontSize: 12 }}>{hint}</Text> : null}
      <RNTextInput
        defaultValue={initialValue}
        placeholder={placeholder}
        editable={!disabled}
        onChangeText={onChangeText}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: "#353b45",
          backgroundColor: "#1c202b",
          color: "#e7e9ef",
          fontSize: 13,
        }}
      />
    </View>
  );
}

export function SettingsAction({
  label,
  hint,
  actionLabel,
  disabled,
  onPress,
}: {
  label: string;
  hint?: string;
  actionLabel?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <SettingsRow label={label} hint={hint}>
      <Pressable
        disabled={disabled}
        onPress={onPress}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: 8,
          backgroundColor: "#2d323b",
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Text style={{ color: "#e7e9ef", fontSize: 13 }}>{actionLabel ?? label}</Text>
      </Pressable>
    </SettingsRow>
  );
}
