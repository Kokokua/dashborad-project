"use client";

export function PrintButton({ label = "พิมพ์ / บันทึก PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()}
      className="no-print rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-muted hover:border-accent hover:text-accent">
      {label}
    </button>
  );
}
