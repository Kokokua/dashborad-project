// Just enough Markdown for the repo's own docs (headings, tables, fenced code, lists, quotes, `code`, **bold**, links),
// so the Event API page shows docs/*.md as they are instead of a second copy that drifts (P-29).
// ponytail: trusted repo files only; swap for a real parser (e.g. react-markdown) if users ever supply the text.
import type { ReactNode } from "react";

type LinkFn = (href: string) => string | null; // null: show the link text only

function inline(text: string, link: LinkFn, key = ""): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).filter(Boolean).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={k} className="rounded bg-bg px-1 font-mono text-[0.85em]">{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={k}>{inline(part.slice(2, -2), link, k)}</strong>;
    const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (m) {
      const href = link(m[2]);
      return href ? <a key={k} href={href} className="text-accent hover:underline">{inline(m[1], link, k)}</a> : <span key={k}>{inline(m[1], link, k)}</span>;
    }
    return part;
  });
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function Markdown({ source, link, idPrefix }: { source: string; link: LinkFn; idPrefix: string }) {
  const lines = source.replace(/\r/g, "").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `${idPrefix}-${i}`;
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) body.push(lines[i]);
      i++;
      out.push(<pre key={k} className="overflow-x-auto rounded-lg bg-bg p-3 text-xs leading-snug">{body.join("\n")}</pre>);
      continue;
    }
    const h = line.match(/^(#{1,3}) (.*)/);
    if (h) {
      const level = h[1].length;
      const cls = level === 1 ? "text-xl font-semibold" : level === 2 ? "mt-4 text-lg font-semibold" : "mt-2 font-semibold";
      const Tag = (level === 1 ? "h2" : level === 2 ? "h3" : "h4") as "h2" | "h3" | "h4"; // the page owns h1
      out.push(<Tag key={k} className={cls}>{inline(h[2], link, k)}</Tag>);
      i++;
      continue;
    }
    const take = (test: (l: string) => boolean) => { const block: string[] = []; while (i < lines.length && test(lines[i])) block.push(lines[i++]); return block; };
    if (line.startsWith("|")) {
      const [head, , ...body] = take((l) => l.startsWith("|"));
      out.push(
        <div key={k} className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead><tr className="text-left text-xs text-muted">{cells(head).map((c, j) => <th key={j} scope="col" className="border-b border-line px-2 py-1 font-medium">{inline(c, link, `${k}h${j}`)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri} className="border-b border-line align-top">{cells(r).map((c, j) => <td key={j} className="px-2 py-1.5">{inline(c, link, `${k}r${ri}c${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>);
      continue;
    }
    if (line.startsWith(">")) {
      const block = take((l) => l.startsWith(">"));
      out.push(<blockquote key={k} className="rounded-lg border-l-4 border-accent bg-accent-soft px-3 py-2 text-sm">
        {block.map((l, j) => <p key={j}>{inline(l.replace(/^>\s?/, ""), link, `${k}q${j}`)}</p>)}</blockquote>);
      continue;
    }
    if (/^(- |\d+\. )/.test(line)) {
      const ordered = /^\d+\. /.test(line);
      const block = take((l) => /^(- |\d+\. )/.test(l));
      const items = block.map((l, j) => <li key={j}>{inline(l.replace(/^(- |\d+\. )/, ""), link, `${k}l${j}`)}</li>);
      out.push(ordered ? <ol key={k} className="ml-5 list-decimal text-sm">{items}</ol> : <ul key={k} className="ml-5 list-disc text-sm">{items}</ul>);
      continue;
    }
    const para = take((l) => l.trim() !== "" && !/^(```|#{1,3} |\||>|- |\d+\. )/.test(l));
    out.push(<p key={k} className="text-sm">{para.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l, link, `${k}p${j}`)}</span>)}</p>);
  }
  return <div className="grid gap-2">{out}</div>;
}
