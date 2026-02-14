import { describe, it, expect } from 'vitest'
import { SubmarineConfigSchema } from '../src/config/schema.js'
import { resolveConfig } from '../src/config/loader.js'

describe('Config Schema', () => {
  it('valid config parses correctly', () => {
    const config = {
      repos: [
        { name: 'repo1', path: '/test/repo1', dependsOn: [] },
        { name: 'repo2', path: '/test/repo2', dependsOn: ['repo1'] },
      ],
      defaults: {},
    }
    expect(() => SubmarineConfigSchema.parse(config)).not.toThrow()
  })

  it('missing repos fails', () => {
    expect(() => SubmarineConfigSchema.parse({ defaults: {} })).toThrow()
  })

  it('empty repos array fails', () => {
    expect(() => SubmarineConfigSchema.parse({ repos: [] })).toThrow()
  })

  it('unknown addStrategy fails', () => {
    const config = {
      repos: [{ path: '/test', addStrategy: 'invalid' }],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow()
  })

  it('dependsOn referencing nonexistent repo fails', () => {
    const config = {
      repos: [
        { name: 'a', path: '/a', dependsOn: ['missing'] },
      ],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow(/unknown repo/)
  })

  it('duplicate repo names fail', () => {
    const config = {
      repos: [
        { name: 'dup', path: '/a' },
        { name: 'dup', path: '/b' },
      ],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow(/duplicate/i)
  })

  it('defaults merge correctly', () => {
    const config = SubmarineConfigSchema.parse({
      repos: [
        { path: '/a', addStrategy: 'all' },
        { path: '/b' },
      ],
      defaults: { addStrategy: 'tracked' },
    })

    const resolved = resolveConfig(config)
    expect(resolved.repos[0].addStrategy).toBe('all')
    expect(resolved.repos[1].addStrategy).toBe('tracked')
  })

  it('name defaults to path basename', () => {
    const config = SubmarineConfigSchema.parse({
      repos: [{ path: '/foo/bar/my-repo' }],
    })

    const resolved = resolveConfig(config)
    expect(resolved.repos[0].name).toBe('my-repo')
  })
})
