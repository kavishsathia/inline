import { parseArgs } from "./args";
import { runComment } from "./commands/comment";
import { runDismiss } from "./commands/dismiss";
import { runList } from "./commands/list";
import { runPath } from "./commands/path";

const USAGE = `inline — anchor agent commentary to the lines it's about

Usage:
  inline comment <file>:<line> "message"      Leave a comment on a line
  inline comment <file>:<line> "msg" --kind risk
  inline comment <file>:<line> "Which?" --kind decision \\
    --option "A::why A;-downside" --option "B::why B" --recommend A
  inline list                                 List comments on this branch
  inline dismiss <id>                         Dismiss a comment by id (prefix ok)
  inline dismiss <file>:<line>                Dismiss comment(s) at a location
  inline dismiss --all                        Dismiss every comment on this branch
  inline path                                 Print the active store path

Comment options:
  --file <path>     File the comment is on (or use <file>:<line> shorthand)
  --line <n>        1-based line number
  --author <name>   Defaults to "agent"
  --kind <k>        note (default) | risk | done | decision
  --seq <n>         Narrative order; auto-incremented when omitted

Decision options (--kind decision):
  --option "label::consideration;+pro;-con"   Repeatable; needs ≥2
  --recommend <label>                         Mark the suggested choice
  --timeout <seconds>                         Max block time (default 600)

  A decision BLOCKS: it pops a native chooser and does not return until you
  pick. The chosen label is printed to stdout for the agent to read.
`;

function main(): void {
  const [, , command, ...rest] = process.argv;
  const args = parseArgs(rest);

  switch (command) {
    case "comment":
      runComment(args);
      break;
    case "list":
      runList(args);
      break;
    case "dismiss":
      runDismiss(args);
      break;
    case "path":
      runPath(args);
      break;
    case undefined:
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(USAGE);
      break;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${USAGE}`);
      process.exit(1);
  }
}

main();
