import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
export interface Discovery {
    readonly profiles: readonly string[];
    readonly evidence: readonly string[];
}
export function inspectRepository(root: string): Discovery {
    const profiles: string[] = [], evidence: string[] = [];
    const has = (p: string) => existsSync(join(root, p));
    if (has('gradlew') && (has('settings.gradle.kts') || has('settings.gradle'))) {
        profiles.push('kotlin-jvm');
        evidence.push('Gradle wrapper and settings; verify JVM/MPP targets explicitly');
    }
    if (has('pyproject.toml') && has('uv.lock')) {
        profiles.push('python-uv');
        evidence.push('pyproject.toml and uv.lock; verify interpreter versions and Poe aliases');
    }
    const tex = readdirSync(root).filter(p => p.endsWith('.tex'));
    if (tex.length) {
        profiles.push('latex-paper');
        evidence.push('Top-level TeX sources: ' + tex.sort().join(', '));
    }
    if (has('package.json') && !profiles.length) {
        profiles.push('typescript-npm');
        evidence.push('package.json; verify application scripts, not just release tooling');
    }
    return { profiles, evidence };
}
