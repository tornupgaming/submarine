export class FakeGit {
    state;
    commits = [];
    adds = [];
    failures = new Set();
    constructor(state = new Map()) {
        this.state = state;
    }
    async status(repoPath) {
        if (this.failures.has(repoPath)) {
            throw new Error(`FakeGit: simulated failure for ${repoPath}`);
        }
        const data = this.state.get(repoPath);
        if (!data)
            throw new Error(`FakeGit: no state for ${repoPath}`);
        return data.status;
    }
    async branch(repoPath) {
        if (this.failures.has(repoPath)) {
            throw new Error(`FakeGit: simulated failure for ${repoPath}`);
        }
        const data = this.state.get(repoPath);
        if (!data)
            throw new Error(`FakeGit: no state for ${repoPath}`);
        return data.branch;
    }
    async add(repoPath, strategy) {
        if (this.failures.has(repoPath)) {
            throw new Error(`FakeGit: simulated failure for ${repoPath}`);
        }
        this.adds.push({ repoPath, strategy });
    }
    async commit(repoPath, message) {
        if (this.failures.has(repoPath)) {
            throw new Error(`FakeGit: simulated failure for ${repoPath}`);
        }
        this.commits.push({ repoPath, message });
        return 'abc1234';
    }
    getCommits() {
        return this.commits;
    }
    getAdds() {
        return this.adds;
    }
    setFailure(repoPath) {
        this.failures.add(repoPath);
    }
}
//# sourceMappingURL=fake.js.map