import { writeFile } from 'fs/promises';
import { resolve } from 'path';
import { access, constants } from 'fs/promises';
const TEMPLATE = {
    repos: [
        {
            name: 'my-app',
            path: '../my-app',
            dependsOn: [],
        },
        {
            name: 'my-lib',
            path: '../my-lib',
            dependsOn: [],
        },
    ],
    defaults: {
        addStrategy: 'tracked',
        commitMessage: null,
        skipClean: true,
        failFast: false,
        detachedHeadPolicy: 'skip',
    },
};
export async function initCommand(flags) {
    const force = flags.force === true;
    const configPath = typeof flags.config === 'string'
        ? resolve(flags.config)
        : resolve(process.cwd(), 'submarine.json');
    // Check if file exists
    if (!force) {
        try {
            await access(configPath, constants.F_OK);
            console.error(`File already exists: ${configPath}`);
            console.error('Use --force to overwrite.');
            return 1;
        }
        catch {
            // File doesn't exist, good
        }
    }
    const content = JSON.stringify(TEMPLATE, null, 2) + '\n';
    await writeFile(configPath, content, 'utf-8');
    console.log(`Created ${configPath}`);
    return 0;
}
//# sourceMappingURL=init.js.map