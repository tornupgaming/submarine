import { loadConfig, resolveConfig, ConfigError } from '../config/loader.js';
import { ExecGit } from '../git/exec.js';
import { buildPlan } from '../planner/planner.js';
import { executePlan } from '../executor/executor.js';
export async function commitCommand(flags) {
    const message = typeof flags.message === 'string' ? flags.message : undefined;
    const dryRun = flags['dry-run'] === true;
    const verbose = flags.verbose === true;
    const configPath = typeof flags.config === 'string' ? flags.config : undefined;
    const failFast = flags['fail-fast'] === true;
    const only = typeof flags.only === 'string' ? flags.only.split(',') : undefined;
    const exclude = typeof flags.exclude === 'string' ? flags.exclude.split(',') : undefined;
    const addStrategy = typeof flags['add-strategy'] === 'string'
        ? flags['add-strategy']
        : undefined;
    if (!message) {
        console.error('Error: --message (-m) is required');
        return 1;
    }
    try {
        // 1. Load and resolve config
        const raw = await loadConfig(configPath);
        const config = resolveConfig(raw);
        // 2. Create git instance
        const git = new ExecGit();
        // 3. Build plan
        const plan = await buildPlan(config, git, {
            message,
            dryRun,
            only,
            exclude,
            addStrategy,
            failFast,
        });
        // 4. Dry run: print preview and exit
        if (dryRun) {
            printPreview(plan);
            return 0;
        }
        // 5. Execute plan with progress
        const results = await executePlan(plan, git, {
            failFast,
            verbose,
            onProgress: (event) => printProgress(event, verbose),
        });
        // 6. Print results
        printResults(results);
        // 7. Exit code: 0 if all succeeded, failure count otherwise
        const failures = results.filter(r => r.error).length;
        return failures;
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
function printPreview(plan) {
    console.log('Dry Run Preview');
    console.log('===============');
    console.log(`Message: ${plan.message}`);
    console.log(`Repos:   ${plan.repos.length}`);
    console.log('');
    for (const repo of plan.repos) {
        const status = repo.willSkip
            ? `SKIP (${repo.skipReason})`
            : formatChanges(repo);
        const branch = repo.branch.detached
            ? `(detached @ ${repo.branch.sha})`
            : repo.branch.name ?? 'unknown';
        console.log(`  ${repo.order + 1}. ${repo.name}`);
        console.log(`     Path:     ${repo.path}`);
        console.log(`     Branch:   ${branch}`);
        console.log(`     Strategy: ${repo.addStrategy}`);
        console.log(`     Status:   ${status}`);
        console.log('');
    }
}
function formatChanges(repo) {
    const parts = [];
    if (repo.status.staged > 0)
        parts.push(`${repo.status.staged} staged`);
    if (repo.status.modified > 0)
        parts.push(`${repo.status.modified} modified`);
    if (repo.status.untracked > 0)
        parts.push(`${repo.status.untracked} untracked`);
    return parts.length > 0 ? parts.join(', ') : 'clean';
}
function printProgress(event, verbose) {
    const prefix = `[${event.index + 1}/${event.total}]`;
    switch (event.type) {
        case 'start':
            if (verbose)
                console.log(`${prefix} ${event.repo.name}: starting...`);
            break;
        case 'skip':
            console.log(`${prefix} ${event.repo.name}: skipped (${event.repo.skipReason})`);
            break;
        case 'add':
            if (verbose)
                console.log(`${prefix} ${event.repo.name}: staging (${event.repo.addStrategy})...`);
            break;
        case 'commit':
            if (verbose)
                console.log(`${prefix} ${event.repo.name}: committing...`);
            break;
        case 'success':
            console.log(`${prefix} ${event.repo.name}: committed ${event.sha}`);
            break;
        case 'error':
            console.error(`${prefix} ${event.repo.name}: ERROR ${event.error}`);
            break;
    }
}
function printResults(results) {
    console.log('');
    console.log('Results');
    console.log('=======');
    const committed = results.filter(r => r.sha);
    const skipped = results.filter(r => r.skipped);
    const failed = results.filter(r => r.error);
    console.log(`  Committed: ${committed.length}`);
    console.log(`  Skipped:   ${skipped.length}`);
    console.log(`  Failed:    ${failed.length}`);
    if (failed.length > 0) {
        console.log('');
        console.log('Failures:');
        for (const f of failed) {
            console.log(`  - ${f.repoName}: ${f.error}`);
        }
    }
}
//# sourceMappingURL=commit.js.map