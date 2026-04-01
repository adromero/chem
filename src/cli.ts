import { cmdCheck } from "./cmd-check.js";
import { cmdScaffold } from "./cmd-scaffold.js";
import { cmdAnalyze } from "./cmd-analyze.js";

const VERSION = "0.1.0";

const R = "\x1b[0m";
const BLD = "\x1b[1m";
const DIM = "\x1b[2m";

function usage(): never {
  console.log(`
${BLD}chem${R} v${VERSION} — structural toolkit for chemistry-based architecture

${BLD}Commands:${R}
  ${BLD}check${R}     <workspace.yaml>  Validate manifests and filesystem
  ${BLD}scaffold${R}  <workspace.yaml>  Generate stub files from manifests
  ${BLD}analyze${R}   <workspace.yaml>  Check real TypeScript imports against bond rules

${BLD}Examples:${R}
  ${DIM}chem check workspace.yaml --manifest-only${R}
  ${DIM}chem scaffold workspace.yaml --dry-run${R}
  ${DIM}chem analyze workspace.yaml${R}

${BLD}Options:${R}
  -h, --help    Show this help
  -V, --version Show version
`);
  process.exit(0);
}

function main(): void {
  const argv = process.argv.slice(2);

  if (argv.includes("-V") || argv.includes("--version")) {
    console.log(VERSION);
    process.exit(0);
  }

  const command = argv[0];

  if (!command || command === "-h" || command === "--help") {
    usage();
  }

  const rest = argv.slice(1);

  switch (command) {
    case "check":
      cmdCheck(rest);
      break;
    case "scaffold":
      cmdScaffold(rest);
      break;
    case "analyze":
      cmdAnalyze(rest);
      break;
    default:
      console.error(`Unknown command: ${command}\n`);
      usage();
  }
}

main();
