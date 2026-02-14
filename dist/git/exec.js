import { execFile } from 'child_process';
import { promisify } from 'util';
import { resolve } from 'path';
import { access, constants } from 'fs/promises';
const exec = promisify(execFile);
export class ExecGit {
    async status(repoPath) {
        const cwd = resolve(repoPath);
        // Check for merge/rebase in progress
        const rebasing = await this.checkPath(`${cwd}/.git/rebase-merge`) ||
            await this.checkPath(`${cwd}/.git/rebase-apply`);
        const conflicted = await this.checkPath(`${cwd}/.git/MERGE_HEAD`);
        const { stdout } = await exec('git', ['status', '--porcelain=v1'], { cwd });
        let staged = 0;
        let modified = 0;
        let untracked = 0;
        for (const line of stdout.split('\n')) {
            if (!line)
                continue;
            const x = line[0];
            const y = line[1];
            if (x !== ' ' && x !== '?')
                staged++;
            if (y !== ' ' && y !== '?')
                modified++;
            if (x === '?' && y === '?')
                untracked++;
        }
        return {
            dirty: staged > 0 || modified > 0 || untracked > 0,
            staged,
            modified,
            untracked,
            conflicted,
            rebasing,
        };
    }
    async branch(repoPath) {
        const cwd = resolve(repoPath);
        let name = null;
        let detached = false;
        try {
            const { stdout } = await exec('git', ['symbolic-ref', 'HEAD'], { cwd });
            name = stdout.trim().replace('refs/heads/', '');
        }
        catch {
            detached = true;
        }
        const { stdout: sha } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd });
        return {
            name,
            detached,
            sha: sha.trim(),
        };
    }
    async add(repoPath, strategy) {
        const cwd = resolve(repoPath);
        if (strategy === 'staged')
            return; // no-op
        const flag = strategy === 'all' ? '-A' : '-u';
        await exec('git', ['add', flag], { cwd });
    }
    async commit(repoPath, message) {
        const cwd = resolve(repoPath);
        await exec('git', ['commit', '-m', message], { cwd });
        const { stdout } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd });
        return stdout.trim();
    }
    async checkPath(path) {
        try {
            await access(path, constants.F_OK);
            return true;
        }
        catch {
            return false;
        }
    }
}
//# sourceMappingURL=exec.js.map