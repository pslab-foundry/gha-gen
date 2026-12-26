import type { Job, Step, Permissions } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { boolean, choice, env, keys, object, path, runnerList, setup, string, strings, token } from './input.js';
import { checkout } from './lowering.js';
export function branchList(v: unknown, fallback: readonly string[] = ['master', 'main']): string[] {
    return strings(v, 'stable branches', fallback).map(b => {
        if (!/^[A-Za-z0-9][A-Za-z0-9_./-]*$/.test(b) || b.includes('..') || b.endsWith('/') || b.endsWith('.lock'))
            throw new Error(`Invalid branch: ${b}`);
        return b;
    });
}
export function publishCondition(branches: readonly string[], manual: boolean): string {
    const event = manual ? "(github.event_name == 'push' || github.event_name == 'workflow_dispatch')" : "github.event_name == 'push'";
    return expression(`${event} && (${branches.map(b => `github.ref == 'refs/heads/${b}'`).join(' || ')})`);
}
export function artifactNames(jobs: Readonly<Record<string, Job>>, action: (id: string) => string): Set<string> {
    const seen = new Set<string>();
    for (const job of Object.values(jobs))
        for (const s of job.steps) {
            if (s.uses !== action('upload'))
                continue;
            const template = string(s.with?.['name'], 'artifact name');
            // A matrix job uploads once per cell.
            for (const cell of job.strategy?.matrix.include ?? [{}]) {
                const name = template.replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (match, key: string) => cell[key] ?? match);
                if (seen.has(name))
                    throw new Error(`Duplicate artifact producer: ${name}`);
                seen.add(name);
            }
        }
    return seen;
}
/** Inputs that keep setup actions from caching unless a step asks for it: setup-uv, setup-gradle and (with `packageManager`) setup-node cache by default. */
const withoutCache: Readonly<Record<string, Readonly<Record<string, boolean>>>> = {
    'actions/setup-node': { 'package-manager-cache': false },
    'astral-sh/setup-uv': { 'enable-cache': false },
    'gradle/actions/setup-gradle': { 'cache-disabled': true },
};
/** A job holding release credentials restores no cache by default: validation jobs, which run every dependency's code, write them. */
export const uncached = (job: Job): Job => ({ ...job, steps: job.steps.map(s => {
    const inputs = withoutCache[s.uses?.split('@')[0] ?? ''];
    return inputs ? { ...s, with: { ...inputs, ...s.with } } : s;
}) });
export function secretMap(v: unknown): Record<string, string> {
    const result = env(v, 'release secrets');
    for (const [k, name] of Object.entries(result)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
            throw new Error(`Invalid secret name for ${k}`);
        result[k] = expression(`secrets.${name}`);
    }
    return result;
}
function permissions(v: unknown): Permissions {
    const p = object(v ?? {}, 'release permissions');
    const result: Record<string, 'read' | 'write' | 'none'> = { contents: 'write' };
    keys(p, ['contents', 'packages', 'id-token', 'issues', 'pull-requests', 'actions', 'checks', 'deployments', 'attestations'], 'release permissions');
    for (const [k, value] of Object.entries(p))
        result[k] = choice(value, `permission ${k}`, ['read', 'write', 'none'] as const, 'none');
    if (result['contents'] !== 'write')
        throw new Error('Release requires contents: write');
    return result;
}
const timestampScript = `# Releases the downloaded artifacts under a version made of the run's start and id, so that re-running keeps it.
set -euo pipefail
created=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" --jq .created_at)
version="$(date -u -d "$created" +%Y.%m.%d-%H-%M-%S)-$GITHUB_RUN_ID"
if gh release view "$version" >/dev/null 2>&1; then
  target=$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$version" --jq .object.sha)
  [ "$target" = "$GITHUB_SHA" ] || { echo "Existing release has a different target" >&2; exit 1; }
  # A re-run after the release was made: nothing is left to do.
  echo "Preserving existing release $version"; exit 0
fi
if gh api --silent "repos/$GITHUB_REPOSITORY/git/ref/tags/$version" 2>/dev/null; then
  echo "Tag exists without a release; refusing to reuse it" >&2; exit 1
fi
mapfile -d '' assets < <(find "$RUNNER_TEMP/release-assets" -type f -print0 | sort -z)
[ "\${#assets[@]}" -gt 0 ] || { echo 'No release assets' >&2; exit 1; }
# A release cannot hold two files of the same name.
declare -A names=()
for file in "\${assets[@]}"; do
  name=$(basename "$file")
  if [[ -v 'names[$name]' ]]; then echo "Duplicate release asset basename: $name" >&2; exit 1; fi
  names[$name]=1
done
gh release create "$version" "\${assets[@]}" --target "$GITHUB_SHA" --title "$version" --notes "Validated artifacts from $GITHUB_SHA."
`;
export function releaseJob(raw: unknown, stable: readonly string[], jobs: Readonly<Record<string, Job>>, action: (id: string) => string): Job | undefined {
    const names = artifactNames(jobs, action);
    if (raw === undefined)
        return;
    const r = object(raw, 'release');
    keys(r, ['provider', 'managed', 'runner', 'branches', 'manual', 'artifact', 'secrets', 'command', 'setup', 'permissions', 'toolchain', 'nodeVersion', 'javaVersion', 'javaVendor', 'gradleInputs'], 'release');
    const provider = choice(r['provider'], 'release provider', ['semantic-release', 'timestamp'] as const, 'semantic-release');
    const runner = runnerList([string(r['runner'], 'release runner', 'ubuntu-latest')], 'release runner', [])[0]!;
    const condition = publishCondition(branchList(r['branches'], stable), boolean(r['manual'], 'release manual'));
    const base = { name: 'Release', 'runs-on': runner, needs: ['gate'], if: condition, concurrency: { group: 'release', 'cancel-in-progress': false } };
    if (provider === 'timestamp') {
        keys(r, ['provider', 'managed', 'runner', 'branches', 'manual', 'artifact'], 'timestamp release');
        if (!runner.startsWith('ubuntu'))
            throw new Error('Timestamp release requires Ubuntu');
        const artifacts = typeof r['artifact'] === 'string' ? [r['artifact']] : strings(r['artifact'], 'release artifact');
        for (const name of artifacts)
            if (!names.has(name))
                throw new Error(`Unknown release artifact: ${name}`);
        // One directory per artifact: equal file names are reported as duplicates instead of overwriting each other.
        const downloads: Step[] = artifacts.map(name => ({ name: artifacts.length > 1 ? `Download validated release assets (${name})` : 'Download validated release assets', uses: action('download'), with: { name, path: `${expression('runner.temp')}/release-assets${artifacts.length > 1 ? '/' + name : ''}` } }));
        return { ...base, permissions: { contents: 'write', actions: 'read' }, steps: [...downloads, { name: 'Publish immutable timestamp release', shell: 'bash', env: { GH_TOKEN: expression('github.token'), GH_REPO: expression('github.repository') }, run: timestampScript }] };
    }
    if (r['artifact'] !== undefined)
        throw new Error('semantic-release uses external config to prepare its own assets');
    const toolchain = choice(r['toolchain'], 'release toolchain', ['node', 'uv', 'gradle'] as const, 'node');
    if (toolchain !== 'gradle' && (r['javaVersion'] !== undefined || r['javaVendor'] !== undefined || r['gradleInputs'] !== undefined))
        throw new Error('Gradle release options require toolchain: gradle');
    const steps: Step[] = [{ ...checkout(action), with: { 'persist-credentials': false, 'fetch-depth': 0 } }];
    if (toolchain === 'uv')
        steps.push({ name: 'Install uv', uses: action('uv') }, { name: 'Sync locked Python environment', shell: 'bash', run: 'uv sync --locked' });
    // The project locks its own semantic-release in package.json, which therefore knows the Node version it needs.
    const node = r['nodeVersion'] === undefined ? { 'node-version-file': 'package.json' } : { 'node-version': token(string(r['nodeVersion'], 'Node release version'), 'Node version') };
    steps.push({ name: 'Set up Node', uses: action('node'), with: node }, ...setup(r['setup'], 'release setup'));
    const credentials = { GITHUB_TOKEN: expression('github.token'), ...secretMap(r['secrets']) };
    const cmd = string(r['command'], 'release command', 'npm ci && npx --no-install semantic-release');
    if (toolchain === 'gradle') {
        const allowed = ['maven-central-username', 'maven-central-password', 'signing-key', 'signing-password', 'npm-token', 'github-token', 'gradle-publish-key', 'gradle-publish-secret', 'custom-secret-0', 'custom-secret-1', 'custom-secret-2', 'custom-secret-3', 'custom-secret-4'];
        const rawInputs = object(r['gradleInputs'] ?? {}, 'Gradle secret inputs');
        keys(rawInputs, allowed, 'Gradle secret inputs');
        const inputs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawInputs)) {
            const name = string(v, 'Gradle secret');
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
                throw new Error('Invalid Gradle secret');
            inputs[k] = expression(`secrets.${name}`);
        }
        steps.push({ name: 'Release through Gradle backend', uses: action('gradle'), env: credentials, with: { 'java-version': token(string(r['javaVersion'], 'release Java', '21'), 'Java version'), 'java-distribution': token(string(r['javaVendor'], 'release Java vendor', 'temurin'), 'vendor'), 'enable-cache': false, 'should-run-codecov': false, 'should-deploy': true, 'retries-on-failure': 1, 'build-command': 'true', 'check-command': 'true', 'deploy-command': cmd, 'github-token': credentials.GITHUB_TOKEN, ...inputs } });
    }
    else
        steps.push({ name: 'Run semantic-release', shell: 'bash', env: credentials, run: cmd });
    return { ...base, permissions: permissions(r['permissions']), steps };
}
export function documentationJobs(raw: unknown, stable: readonly string[], action: (id: string) => string, retentionDays: number): {
    build?: Job;
    deploy?: Job;
} {
    if (raw === undefined)
        return {};
    const d = object(raw, 'documentation');
    keys(d, ['command', 'path', 'runner', 'cwd', 'setup', 'pages'], 'documentation');
    const runner = runnerList([string(d['runner'], 'docs runner', 'ubuntu-latest')], 'docs runner', [])[0]!;
    const output = path(d['path'], 'docs output');
    const pages = boolean(d['pages'], 'Pages');
    const condition = publishCondition(stable, false);
    const steps: Step[] = [checkout(action), ...setup(d['setup'], 'docs setup'), { name: 'Build documentation', shell: 'bash', run: string(d['command'], 'docs command'), 'working-directory': path(d['cwd'], 'docs cwd') }, { name: 'Upload site preview', uses: action('upload'), with: { name: 'documentation-site', path: output, 'if-no-files-found': 'error', 'retention-days': retentionDays } }];
    if (pages)
        steps.push({ name: 'Upload Pages artifact', if: condition, uses: action('pages-upload'), with: { path: output } });
    const build: Job = { name: 'Docs', 'runs-on': runner, permissions: { contents: 'read' }, steps };
    if (!pages)
        return { build };
    return { build, deploy: { name: 'Deploy GitHub Pages', 'runs-on': 'ubuntu-latest', needs: ['gate'], if: condition, permissions: { contents: 'read', pages: 'write', 'id-token': 'write' }, environment: { name: 'github-pages', url: expression('steps.deployment.outputs.page_url') }, concurrency: { group: 'pages', 'cancel-in-progress': false }, steps: [{ name: 'Deploy site', id: 'deployment', uses: action('pages-deploy') }] } };
}
