/**
 * Minimal flag parser: collects `--key value` / `--key=value` / `--flag`.
 * A flag repeated more than once accumulates into an array (e.g. `--option`).
 */
export type FlagValue = string | true | string[];

export interface ParsedArgs {
  flags: Record<string, FlagValue>;
  positionals: string[];
}

/** Coerce a flag value to a list (dropping bare booleans). */
export function asList(v: FlagValue | undefined): string[] {
  if (v === undefined || v === true) return [];
  return Array.isArray(v) ? v : [v];
}

export function parseArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, FlagValue> = {};
  const positionals: string[] = [];

  const set = (key: string, value: string | true): void => {
    const existing = flags[key];
    if (existing === undefined) {
      flags[key] = value;
    } else if (value === true) {
      // a repeated bare flag is a no-op
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else if (existing === true) {
      flags[key] = value;
    } else {
      flags[key] = [existing, value];
    }
  };

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith("--")) {
      const eq = tok.indexOf("=");
      if (eq !== -1) {
        set(tok.slice(2, eq), tok.slice(eq + 1));
      } else {
        const key = tok.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          set(key, next);
          i++;
        } else {
          set(key, true);
        }
      }
    } else {
      positionals.push(tok);
    }
  }

  return { flags, positionals };
}
