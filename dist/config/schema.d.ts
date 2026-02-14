import { z } from 'zod';
export declare const AddStrategySchema: z.ZodEnum<["all", "tracked", "staged"]>;
export declare const DetachedHeadPolicySchema: z.ZodEnum<["skip", "error", "commit"]>;
export declare const RepoConfigSchema: z.ZodObject<{
    name: z.ZodOptional<z.ZodString>;
    path: z.ZodString;
    dependsOn: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    addStrategy: z.ZodOptional<z.ZodEnum<["all", "tracked", "staged"]>>;
    branch: z.ZodOptional<z.ZodString>;
    enabled: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    path: string;
    dependsOn: string[];
    enabled: boolean;
    name?: string | undefined;
    addStrategy?: "all" | "tracked" | "staged" | undefined;
    branch?: string | undefined;
}, {
    path: string;
    name?: string | undefined;
    dependsOn?: string[] | undefined;
    addStrategy?: "all" | "tracked" | "staged" | undefined;
    branch?: string | undefined;
    enabled?: boolean | undefined;
}>;
export declare const DefaultsSchema: z.ZodObject<{
    addStrategy: z.ZodDefault<z.ZodEnum<["all", "tracked", "staged"]>>;
    commitMessage: z.ZodDefault<z.ZodNullable<z.ZodString>>;
    skipClean: z.ZodDefault<z.ZodBoolean>;
    failFast: z.ZodDefault<z.ZodBoolean>;
    detachedHeadPolicy: z.ZodDefault<z.ZodEnum<["skip", "error", "commit"]>>;
}, "strip", z.ZodTypeAny, {
    addStrategy: "all" | "tracked" | "staged";
    commitMessage: string | null;
    skipClean: boolean;
    failFast: boolean;
    detachedHeadPolicy: "skip" | "error" | "commit";
}, {
    addStrategy?: "all" | "tracked" | "staged" | undefined;
    commitMessage?: string | null | undefined;
    skipClean?: boolean | undefined;
    failFast?: boolean | undefined;
    detachedHeadPolicy?: "skip" | "error" | "commit" | undefined;
}>;
export declare const SubmarineConfigSchema: z.ZodEffects<z.ZodObject<{
    repos: z.ZodArray<z.ZodObject<{
        name: z.ZodOptional<z.ZodString>;
        path: z.ZodString;
        dependsOn: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
        addStrategy: z.ZodOptional<z.ZodEnum<["all", "tracked", "staged"]>>;
        branch: z.ZodOptional<z.ZodString>;
        enabled: z.ZodDefault<z.ZodBoolean>;
    }, "strip", z.ZodTypeAny, {
        path: string;
        dependsOn: string[];
        enabled: boolean;
        name?: string | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
    }, {
        path: string;
        name?: string | undefined;
        dependsOn?: string[] | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
        enabled?: boolean | undefined;
    }>, "many">;
    defaults: z.ZodDefault<z.ZodObject<{
        addStrategy: z.ZodDefault<z.ZodEnum<["all", "tracked", "staged"]>>;
        commitMessage: z.ZodDefault<z.ZodNullable<z.ZodString>>;
        skipClean: z.ZodDefault<z.ZodBoolean>;
        failFast: z.ZodDefault<z.ZodBoolean>;
        detachedHeadPolicy: z.ZodDefault<z.ZodEnum<["skip", "error", "commit"]>>;
    }, "strip", z.ZodTypeAny, {
        addStrategy: "all" | "tracked" | "staged";
        commitMessage: string | null;
        skipClean: boolean;
        failFast: boolean;
        detachedHeadPolicy: "skip" | "error" | "commit";
    }, {
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        commitMessage?: string | null | undefined;
        skipClean?: boolean | undefined;
        failFast?: boolean | undefined;
        detachedHeadPolicy?: "skip" | "error" | "commit" | undefined;
    }>>;
}, "strip", z.ZodTypeAny, {
    repos: {
        path: string;
        dependsOn: string[];
        enabled: boolean;
        name?: string | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
    }[];
    defaults: {
        addStrategy: "all" | "tracked" | "staged";
        commitMessage: string | null;
        skipClean: boolean;
        failFast: boolean;
        detachedHeadPolicy: "skip" | "error" | "commit";
    };
}, {
    repos: {
        path: string;
        name?: string | undefined;
        dependsOn?: string[] | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
        enabled?: boolean | undefined;
    }[];
    defaults?: {
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        commitMessage?: string | null | undefined;
        skipClean?: boolean | undefined;
        failFast?: boolean | undefined;
        detachedHeadPolicy?: "skip" | "error" | "commit" | undefined;
    } | undefined;
}>, {
    repos: {
        path: string;
        dependsOn: string[];
        enabled: boolean;
        name?: string | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
    }[];
    defaults: {
        addStrategy: "all" | "tracked" | "staged";
        commitMessage: string | null;
        skipClean: boolean;
        failFast: boolean;
        detachedHeadPolicy: "skip" | "error" | "commit";
    };
}, {
    repos: {
        path: string;
        name?: string | undefined;
        dependsOn?: string[] | undefined;
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        branch?: string | undefined;
        enabled?: boolean | undefined;
    }[];
    defaults?: {
        addStrategy?: "all" | "tracked" | "staged" | undefined;
        commitMessage?: string | null | undefined;
        skipClean?: boolean | undefined;
        failFast?: boolean | undefined;
        detachedHeadPolicy?: "skip" | "error" | "commit" | undefined;
    } | undefined;
}>;
export type SubmarineConfig = z.infer<typeof SubmarineConfigSchema>;
export type RepoConfig = z.infer<typeof RepoConfigSchema>;
export type Defaults = z.infer<typeof DefaultsSchema>;
