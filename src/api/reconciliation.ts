export interface FileChange {
    readonly path: string;
    readonly kind: 'create' | 'update' | 'delete' | 'unchanged';
    readonly before: string | null;
    readonly after: string | null;
}
export interface ChangePlan {
    readonly root: string;
    readonly changes: readonly FileChange[];
    /** Managed files whose edits overlap the generator's changes; applying them requires overwriting the edits. */
    readonly conflicts: readonly string[];
}
