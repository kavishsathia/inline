import { spawnSync } from "child_process";
import type { DecisionOption } from "@inline/shared";

/** swiftDialog binary; override with INLINE_DIALOG_BIN. */
const DIALOG_BIN = process.env.INLINE_DIALOG_BIN || "dialog";

/** Label shown on the escape-hatch button that defers to the VS Code surface. */
export const VSCODE_BUTTON = "Open in VS Code →";

export type DialogOutcome =
  | { kind: "chosen"; label: string }
  | { kind: "vscode" } // user chose to review in the editor instead
  | { kind: "unavailable" } // dialog binary missing or no GUI session
  | { kind: "cancelled" }; // closed / timed out / quit

/** swiftDialog exit codes we care about. */
const EXIT = { button1: 0, button2: 2, info: 3, timer: 4 } as const;

/** Render one option's considerations as a single `<br>`-joined cell. */
function considerationCell(o: DecisionOption): string {
  const lines = (o.considerations ?? []).map((raw) => {
    const s = raw.trim();
    if (s.startsWith("+")) return `+ ${s.slice(1).trim()}`;
    if (s.startsWith("-")) return `− ${s.slice(1).trim()}`;
    return `• ${s}`;
  });
  return lines.join("<br>") || "—";
}

/** Build the markdown body: question, code snippet, considerations table. */
function buildMessage(question: string, location: string, snippet: string, opts: DecisionOption[]): string {
  const rows = opts
    .map((o) => {
      const name = o.recommended ? `**${o.label}** _(recommended)_` : `**${o.label}**`;
      return `| ${name} | ${considerationCell(o)} |`;
    })
    .join("\n");

  return [
    `**${question}** — \`${location}\``,
    "",
    "```",
    snippet,
    "```",
    "",
    "| option | considerations |",
    "| :-- | :-- |",
    rows,
  ].join("\n");
}

const BASE_ARGS = [
  "--icon",
  "SF=arrow.triangle.branch",
  "--iconsize",
  "80",
  "--messagefont",
  "size=14",
  "--width",
  "600",
  "--ontop",
  "--moveable",
];

/**
 * Present a decision as a native swiftDialog popup and block until the human
 * answers. ≤2 options render as buttons; 3+ as a dropdown. The escape-hatch
 * button always defers to the VS Code surface.
 */
export function runDecisionDialog(args: {
  title: string;
  question: string;
  location: string;
  snippet: string;
  options: DecisionOption[];
}): DialogOutcome {
  const { title, question, location, snippet, options } = args;
  const message = buildMessage(question, location, snippet, options);

  const cli =
    options.length <= 2
      ? buttonArgs(title, message, options)
      : selectArgs(title, message, options);

  const res = spawnSync(DIALOG_BIN, cli, { encoding: "utf8" });

  // Binary missing / not launchable → let the caller fall back to VS Code.
  if (res.error) return { kind: "unavailable" };

  const code = res.status ?? -1;
  if (code === EXIT.info) return { kind: "vscode" };
  if (code === EXIT.timer) return { kind: "cancelled" };

  if (options.length <= 2) {
    if (code === EXIT.button1) return { kind: "chosen", label: options[0].label };
    if (code === EXIT.button2 && options[1]) return { kind: "chosen", label: options[1].label };
    return { kind: "cancelled" };
  }

  // Dropdown: on confirm (button1), the picked value is in the JSON on stdout.
  if (code === EXIT.button1) {
    const picked = parseSelectValue(res.stdout, options);
    if (picked) return { kind: "chosen", label: picked };
  }
  return { kind: "cancelled" };
}

function buttonArgs(title: string, message: string, options: DecisionOption[]): string[] {
  const args = [...BASE_ARGS, "--title", title, "--message", message];
  args.push("--button1text", options[0].label);
  if (options[1]) args.push("--button2text", options[1].label);
  args.push("--infobuttontext", VSCODE_BUTTON);
  return args;
}

function selectArgs(title: string, message: string, options: DecisionOption[]): string[] {
  const values = options.map((o) => o.label).join(",");
  const fallbackDefault = options.find((o) => o.recommended)?.label ?? options[0].label;
  return [
    ...BASE_ARGS,
    "--title",
    title,
    "--message",
    message,
    "--selecttitle",
    "choice,required",
    "--selectvalues",
    values,
    "--selectdefault",
    fallbackDefault,
    "--button1text",
    "Confirm",
    "--infobuttontext",
    VSCODE_BUTTON,
    "--json",
  ];
}

/** Pull the chosen label out of swiftDialog's --json output, defensively. */
function parseSelectValue(stdout: string, options: DecisionOption[]): string | undefined {
  const labels = new Set(options.map((o) => o.label));
  try {
    const obj = JSON.parse(stdout) as Record<string, unknown>;
    for (const v of Object.values(obj)) {
      if (typeof v === "string" && labels.has(v)) return v;
      if (v && typeof v === "object") {
        const sv = (v as Record<string, unknown>).selectedValue;
        if (typeof sv === "string" && labels.has(sv)) return sv;
      }
    }
  } catch {
    // Fall through: maybe a plain-text value matched a label.
    const trimmed = stdout.trim();
    if (labels.has(trimmed)) return trimmed;
  }
  return undefined;
}
