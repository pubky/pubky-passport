import type { ComponentPropsWithRef } from "react";

import { cn } from "@/client/ui/shared/mergeClassNames";

type SwitchProps = Omit<ComponentPropsWithRef<"button">, "onChange" | "role" | "type"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/** An on/off toggle (`role="switch"`), 36x20 like the design's switch. */
function Switch({ checked, className, disabled, onCheckedChange, ...props }: SwitchProps) {
  return (
    <button
      aria-checked={checked}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50",
        checked ? "bg-brand" : "bg-muted-foreground/60",
        className,
      )}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      role="switch"
      type="button"
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "block size-4 rounded-full transition-transform",
          checked ? "translate-x-4 bg-background" : "translate-x-0 bg-foreground",
        )}
      />
    </button>
  );
}

export { Switch };
