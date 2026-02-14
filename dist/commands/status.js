import { loadConfig, resolveConfig, ConfigError } from '../config/loader.js';
import { ExecGit } from '../git/exec.js';
export async function statusCommand(flags) {
    const configPath = typeof flags.config === 'string' ? flags.config : undefined;
    try {
        const raw = await loadConfig(configPath);
        const config = resolveConfig(raw);
        const git = new ExecGit();
        // Collect rows
        const rows = [];
        for (const repo of config.repos) {
            let branch = '?';
            let status = '?';
            try {
                const branchInfo = await git.branch(repo.path);
                branch = branchInfo.detached
                    ? `(${branchInfo.sha})`
                    : branchInfo.name ?? 'unknown';
                const repoStatus = await git.status(repo.path);
                if (!repoStatus.dirty) {
                    status = 'clean';
                }
                else {
                    const parts = [];
                    if (repoStatus.staged > 0)
                        parts.push(`${repoStatus.staged}S`);
                    if (repoStatus.modified > 0)
                        parts.push(`${repoStatus.modified}M`);
                    if (repoStatus.untracked > 0)
                        parts.push(`${repoStatus.untracked}U`);
                    status = parts.join(' ');
                }
                if (repoStatus.conflicted)
                    status += ' CONFLICT';
                if (repoStatus.rebasing)
                    status += ' REBASING';
            }
            catch {
                branch = 'error';
                status = 'not a git repo';
            }
            rows.push({ name: repo.name, path: repo.path, branch, status });
        }
        // Calculate column widths
        const headers = { name: 'NAME', path: 'PATH', branch: 'BRANCH', status: 'STATUS' };
        const widths = {
            name: Math.max(headers.name.length, ...rows.map(r => r.name.length)),
            path: Math.max(headers.path.length, ...rows.map(r => r.path.length)),
            branch: Math.max(headers.branch.length, ...rows.map(r => r.branch.length)),
            status: Math.max(headers.status.length, ...rows.map(r => r.status.length)),
        };
        // Print header
        const header = [
            headers.name.padEnd(widths.name),
            headers.path.padEnd(widths.path),
            headers.branch.padEnd(widths.branch),
            headers.status.padEnd(widths.status),
        ].join('  ');
        console.log(header);
        console.log('-'.repeat(header.length));
        // Print rows
        for (const row of rows) {
            console.log([
                row.name.padEnd(widths.name),
                row.path.padEnd(widths.path),
                row.branch.padEnd(widths.branch),
                row.status.padEnd(widths.status),
            ].join('  '));
        }
        return 0;
    }
    catch (err) {
        if (err instanceof ConfigError) {
            console.error(`Config error: ${err.message}`);
            return 1;
        }
        console.error(`Error: ${err instanceof Error ? err.message : err}`);
        return 1;
    }
}
//# sourceMappingURL=status.js.map