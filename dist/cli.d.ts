#!/usr/bin/env node
export interface ParsedArgs {
    command: string;
    flags: Record<string, string | boolean>;
    positionals: string[];
}
export declare function parseArgs(argv: string[]): ParsedArgs;
