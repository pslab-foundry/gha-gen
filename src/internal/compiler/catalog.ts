/** Catalog entries: action path, release tag and the commit SHA the tag resolved to when last verified. */
const pinned: Readonly<Record<string, readonly [path: string, version: string, sha: string]>> = Object.freeze({
    checkout: ['actions/checkout', 'v7.0.1', '3d3c42e5aac5ba805825da76410c181273ba90b1'],
    gradle: ['DanySK/build-check-deploy-gradle-action', '4.0.52', '51381e61be6d527c330f3c69913b5c6256fa15ee'],
    java: ['actions/setup-java', 'v6.3.0', 'd1374f8ac74474200d16ef8ecee22c7ae7a51880'],
    'setup-gradle': ['gradle/actions/setup-gradle', 'v6.4.1', '8da46b539cd8fe6ab27ca75128919a18d757604c'],
    uv: ['astral-sh/setup-uv', 'v10.4.0', '1db35dd8eee11c5894872e0b383ae6c406cf738d'],
    node: ['actions/setup-node', 'v7.1.0', '949feb2413d6458794dcd2491c4babbbce0c15c1'],
    latex: ['DanySK/compile-latex-action', '2.3.12', '09ab82f71f4af8952159a9ca1fc08c87973e2611'],
    upload: ['actions/upload-artifact', 'v7.0.2', 'cf430e030ddbb5b0abf93d22962f4752f3646cd9'],
    download: ['actions/download-artifact', 'v8.0.2', '9000827ccba6bdab643e8b6fd33ac0654aef8333'],
    'pages-upload': ['actions/upload-pages-artifact', 'v5.0.0', 'fc324d3547104276b827a68afc52ff2a11cc49c9'],
    'pages-deploy': ['actions/deploy-pages', 'v5.0.1', '368f82528645a54fb793d4d04e342629a3f51346'],
});
/** Default action references, pinned to full commit SHAs. */
export const defaultActions: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(Object.entries(pinned).map(([id, [path, , sha]]) => [id, `${path}@${sha}`])));
/** Release tags of the pinned catalog references, keyed by `path@sha`; used for review comments and pin verification. */
export const pinnedVersions: ReadonlyMap<string, string> = new Map(Object.values(pinned).map(([path, version, sha]) => [`${path}@${sha}`, version]));
export function actionResolver(overrides: Readonly<Record<string, string>> = {}): (id: string) => string {
    for (const [id, ref] of Object.entries(overrides)) {
        if (!Object.hasOwn(defaultActions, id))
            throw new Error(`Unknown action catalog key: ${id}`);
        if (typeof ref !== 'string' || !/^[\w.-]+\/[\w.-]+(?:\/[\w.-]+)*@[\w./-]+$/.test(ref))
            throw new Error(`Invalid action reference: ${id}`);
    }
    return id => {
        const value = Object.hasOwn(overrides, id) ? overrides[id] : defaultActions[id];
        if (!value)
            throw new Error(`Unknown action: ${id}`);
        return value;
    };
}
/**
 * Concrete images that GitHub's floating runner labels select, as listed in actions/runner-images.
 * shortcut: maintained by hand like the action catalog; update when GitHub moves a -latest label.
 */
export const runnerImages: Readonly<Record<string, string>> = Object.freeze({
    'ubuntu-latest': 'ubuntu-26.04',
    'windows-latest': 'windows-2025',
    'macos-latest': 'macos-26',
    'macos-latest-large': 'macos-26-large',
    'macos-latest-xlarge': 'macos-26-xlarge',
});
/** Resolve floating labels so generated workflows do not move to a new image without regeneration. */
export function resolveRunner(label: string): string {
    const image = Object.hasOwn(runnerImages, label) ? runnerImages[label] : undefined;
    if (image)
        return image;
    if (/latest/.test(label))
        throw new Error(`Cannot resolve floating runner label ${label}; use a concrete label (known: ${Object.keys(runnerImages).join(', ')})`);
    return label;
}
/** npm packages the managed release runs through npx, pinned like actions. */
export const releaseTools: readonly string[] = Object.freeze([
    'semantic-release@26.0.3',
    '@semantic-release/changelog@8.0.0',
    '@semantic-release/exec@8.0.1',
    '@semantic-release/git@12.0.0',
    'conventional-changelog-conventionalcommits@9.3.1',
]);
