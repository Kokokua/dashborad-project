"use client";
import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/** The button of a form that adds something. A second click while the first is on its way is ignored, or a comment would be sent twice.
 *  aria-disabled instead of disabled, so the button keeps the focus. */
export function Submit({ className = "", ...rest }: Omit<ComponentProps<"button">, "onClick">) {
  const { pending } = useFormStatus();
  return <button {...rest} className={`${className} aria-disabled:opacity-50`} aria-disabled={pending || undefined} onClick={(e) => { if (pending) e.preventDefault(); }} />;
}
