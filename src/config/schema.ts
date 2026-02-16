import { z } from 'zod'

export const AddStrategySchema = z.enum(["all", "tracked", "staged"])
export const DetachedHeadPolicySchema = z.enum(["skip", "error", "commit"])

export const RepoConfigSchema = z.object({
  name: z.string().optional(),
  path: z.string(),
  dependsOn: z.array(z.string()).default([]),
  addStrategy: AddStrategySchema.optional(),
  branch: z.string().optional(),
  enabled: z.boolean().default(true),
})

export const DefaultsSchema = z.object({
  addStrategy: AddStrategySchema.default("tracked"),
  commitMessage: z.string().nullable().default(null),
  skipClean: z.boolean().default(true),
  failFast: z.boolean().default(false),
  detachedHeadPolicy: DetachedHeadPolicySchema.default("skip"),
  autoDetectSubmodules: z.boolean().default(false),
})

export const SubmarineConfigSchema = z.object({
  repos: z.array(RepoConfigSchema).min(1),
  defaults: DefaultsSchema.default({}),
}).superRefine((data, ctx) => {
  // Validate all dependsOn references exist
  const names = new Set(data.repos.map((r, i) => r.name || `repo-${i}`))
  data.repos.forEach((repo, i) => {
    repo.dependsOn.forEach(dep => {
      if (!names.has(dep)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `dependsOn references unknown repo: ${dep}`,
          path: ['repos', i, 'dependsOn'],
        })
      }
    })
  })

  // Validate no duplicate names
  const seen = new Set<string>()
  data.repos.forEach((repo, i) => {
    const name = repo.name || `repo-${i}`
    if (seen.has(name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate repo name: ${name}`,
        path: ['repos', i, 'name'],
      })
    }
    seen.add(name)
  })
})

export type SubmarineConfig = z.infer<typeof SubmarineConfigSchema>
export type RepoConfig = z.infer<typeof RepoConfigSchema>
export type Defaults = z.infer<typeof DefaultsSchema>
