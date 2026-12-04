export const defaultActions: Readonly<Record<string, string>> = Object.freeze({
    checkout: 'actions/checkout@v7.0.1',
    gradle: 'DanySK/build-check-deploy-gradle-action@4.0.52',
    java: 'actions/setup-java@v6.3.0',
    'setup-gradle': 'gradle/actions/setup-gradle@v6.4.1',
    uv: 'astral-sh/setup-uv@v10.4.0',
    node: 'actions/setup-node@v7.1.0',
    latex: 'DanySK/compile-latex-action@1f9b8e056b9ae0999804816ecdd636990167aa0d',
    upload: 'actions/upload-artifact@v7.0.2',
    download: 'actions/download-artifact@v8.0.2',
    'pages-upload': 'actions/upload-pages-artifact@v5',
    'pages-deploy': 'actions/deploy-pages@v5',
});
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
