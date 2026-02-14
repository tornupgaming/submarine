#!/usr/bin/env node
import { commitCommand } from './commands/commit.js';
import { statusCommand } from './commands/status.js';
import { initCommand } from './commands/init.js';
import { validateCommand } from './commands/validate.js';
// Short flag mappings
const SHORT_FLAGS = {
    m: 'message',
    n: 'dry-run',
    c: 'config',
    v: 'verbose',
};
export function parseArgs(argv) {
    const flags = {};
    const positionals = [];
    let command = '';
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (!command && !arg.startsWith('-')) {
            command = arg;
            continue;
        }
        // --key=value
        if (arg.startsWith('--') && arg.includes('=')) {
            const eq = arg.indexOf('=');
            const key = arg.slice(2, eq);
            flags[key] = arg.slice(eq + 1);
            continue;
        }
        // --flag or --key value
        if (arg.startsWith('--')) {
            const key = arg.slice(2);
            const next = argv[i + 1];
            if (next && !next.startsWith('-')) {
                flags[key] = next;
                i++;
            }
            else {
                flags[key] = true;
            }
            continue;
        }
        // -short (single char)
        if (arg.startsWith('-') && arg.length >= 2) {
            const short = arg.slice(1);
            const key = SHORT_FLAGS[short] ?? short;
            const next = argv[i + 1];
            // Boolean short flags (no value expected)
            if (key === 'dry-run' || key === 'verbose') {
                flags[key] = true;
            }
            else if (next && !next.startsWith('-')) {
                flags[key] = next;
                i++;
            }
            else {
                flags[key] = true;
            }
            continue;
        }
        positionals.push(arg);
    }
    return { command, flags, positionals };
}
const VERSION = '0.1.0';
const HELP = `submarine v${VERSION} - Multi-repo commit orchestrator

Usage: submarine <command> [options]

Commands:
  commit      Commit across all configured repos
  status      Show status of all configured repos
  init        Generate submarine.json template
  validate    Validate submarine.json config

Options:
  -m, --message <msg>   Commit message
  -n, --dry-run         Preview without committing
  -c, --config <path>   Config file path (default: submarine.json)
  -v, --verbose         Verbose output
      --force           Force overwrite (init command)
      --fail-fast       Stop on first error
      --only <names>    Comma-separated repo names to include
      --exclude <names> Comma-separated repo names to exclude
      --add-strategy    Add strategy: all | tracked | staged
      --help            Show this help
      --version         Show version
`;
async function main() {
    const { command, flags } = parseArgs(process.argv.slice(2));
    if (flags.version) {
        console.log(VERSION);
        return 0;
    }
    if (flags.help || command === 'help' || !command) {
        console.log(HELP);
        return 0;
    }
    switch (command) {
        case 'commit':
            return commitCommand(flags);
        case 'status':
            return statusCommand(flags);
        case 'init':
            return initCommand(flags);
        case 'validate':
            return validateCommand(flags);
        default:
            console.error(`Unknown command: ${command}`);
            console.error('Run "submarine --help" for usage.');
            return 1;
    }
}
main().then(code => {
    process.exitCode = code;
}).catch(err => {
    console.error(err.message ?? err);
    process.exitCode = 1;
});
//# sourceMappingURL=cli.js.map