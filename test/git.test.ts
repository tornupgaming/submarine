import { describe, it, expect } from 'vitest'
import { FakeGit } from '../src/git/fake.js'

describe('FakeGit', () => {
  it('records commits correctly', async () => {
    const fake = new FakeGit(new Map([
      ['/repo1', {
        status: { dirty: true, staged: 1, modified: 0, untracked: 0, conflicted: false, rebasing: false },
        branch: { name: 'main', detached: false, sha: 'abc123' }
      }]
    ]))

    await fake.commit('/repo1', 'test message')

    expect(fake.getCommits()).toEqual([
      { repoPath: '/repo1', message: 'test message' }
    ])
  })

  it('records adds correctly', async () => {
    const fake = new FakeGit(new Map([
      ['/repo1', {
        status: { dirty: true, staged: 0, modified: 1, untracked: 0, conflicted: false, rebasing: false },
        branch: { name: 'main', detached: false, sha: 'abc123' }
      }]
    ]))

    await fake.add('/repo1', 'tracked')

    expect(fake.getAdds()).toEqual([
      { repoPath: '/repo1', strategy: 'tracked' }
    ])
  })

  it('throws when configured to fail', async () => {
    const fake = new FakeGit()
    fake.setFailure('/repo1')

    await expect(fake.status('/repo1')).rejects.toThrow('simulated failure')
  })
})
