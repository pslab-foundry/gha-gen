import type { CallJob, Job, Permissions, Step, Workflow } from '../../api/workflow.js';
import { expression } from '../../api/workflow.js';
import { releaseTools } from './catalog.js';
import { artifactNames, branchList, publishCondition, secretMap } from './delivery.js';
import { boolean, keys, object, path, runnerList, setup, string, strings, token } from './input.js';
import { checkout } from './lowering.js';
/** Component facts a destination needs. */
export interface ComponentInfo {
    readonly profile: string;
    readonly path: string;
}
export interface ManagedRelease {
    readonly job: Job;
    /** CI jobs calling each publication workflow after the release, by job id. */
    readonly calls: Readonly<Record<string, CallJob>>;
    /** CI job summarizing the release and its publications, if any. */
    readonly summary?: Job;
    /** CI job previewing the next release on other branches: semantic-release in dry-run mode. */
    readonly dryRun?: Job;
    /** Publication workflows by file name. */
    readonly workflows: Readonly<Record<string, Workflow>>;
    /** Other generated YAML files by repository path. */
    readonly files: Readonly<Record<string, unknown>>;
}
const families: Readonly<Record<string, readonly string[]>> = {
    npm: ['node-npm', 'typescript-npm'],
    pypi: ['python-uv'],
    gradle: ['kotlin-jvm', 'kotlin-mpp', 'kotlin-mpp-native', 'gradle-plugin'],
};
const assetsDir = '.release-assets';
/** Release rules of the conventional-commits preset used by the reference projects (e.g. gciatto/kt-math). */
function releaseConfig(branches: readonly string[], assets: boolean, changelog: boolean): Record<string, unknown> {
    return {
        branches: [...branches],
        tagFormat: '${version}',
        plugins: [
            ['@semantic-release/commit-analyzer', { preset: 'conventionalcommits', releaseRules: [{ type: 'docs', release: 'patch' }, { type: 'revert', release: 'patch' }, { type: 'chore', scope: 'core-deps', release: 'patch' }, { type: 'chore', scope: 'api-deps', release: 'minor' }] }],
            ['@semantic-release/release-notes-generator', { preset: 'conventionalcommits' }],
            ...(changelog
                ? [
                        ['@semantic-release/changelog', { changelogFile: 'CHANGELOG.md' }],
                        ['@semantic-release/git', { assets: ['CHANGELOG.md'], message: 'chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}' }],
                    ]
                : []),
            // No issue or pull request comments: the release job needs no write access to them.
            ['@semantic-release/github', { ...(assets ? { assets: [{ path: `${assetsDir}/**` }] } : {}), successComment: false, failComment: false, releasedLabels: false }],
            // Outputs of the release step, passed to the publication workflows.
            ['@semantic-release/exec', { successCmd: 'echo "version=${nextRelease.version}" >> "$GITHUB_OUTPUT" && echo "tag=${nextRelease.gitTag}" >> "$GITHUB_OUTPUT"' }],
        ],
    };
}
// Tags of managed releases are plain versions; older tags of the repository, published by hand, may start with v.
const readVersion = 'echo "TAG=$TAG" >> "$GITHUB_ENV"; echo "VERSION=${TAG#v}" >> "$GITHUB_ENV"';
/** Summary of a release without publications; the job shows a failed one. */
const ownSummary = 'if [ -n "$TAG" ]; then echo "## Release $TAG ✅"; else echo "## Release ⏭ no new version"; fi >> "$GITHUB_STEP_SUMMARY"';
const tagInput = { description: 'Release tag to publish', type: 'string', required: true };
/** Markdown summary of the release job and of each publication job (DESTINATIONS: job id -> [destination, workflow file]). */
const summaryScript = String.raw`node - <<'JS'
const fs = require("node:fs");
const { env } = process;
const needs = JSON.parse(env.NEEDS);                  // job -> { result }
const destinations = JSON.parse(env.DESTINATIONS);    // job -> [destination, workflow file]
const out = [];
if (needs.release.result !== "success") out.push("## Release ❌ " + needs.release.result);
else if (!env.TAG) out.push("## Release ⏭ no new version");
else {
  const shown = { success: "✅ published", skipped: "⏭ skipped", cancelled: "🚫 cancelled" };
  const code = String.fromCharCode(96); // a backtick
  const retry = file => "❌ failed: re-run the failed jobs, or " + code + "gh workflow run " + file + " -f tag=" + env.TAG + code;
  const rows = Object.entries(destinations).map(([job, [name, file]]) => {
    const result = needs[job]?.result;
    return [name, result === "failure" ? retry(file) : shown[result] ?? result];
  });
  const failed = Object.keys(destinations).filter(job => needs[job]?.result === "failure").length;
  out.push("## Release " + env.TAG + " " + (failed ? "❌ " + failed + " failed publication" + (failed > 1 ? "s" : "") : "✅"));
  out.push("", "| Destination | Result |", "|---|---|", ...rows.map(r => "| " + r.join(" | ") + " |"));
}
console.log(out.join("\n"));
fs.appendFileSync(env.GITHUB_STEP_SUMMARY, out.join("\n") + "\n");
JS`;
/** The deployment link of a destination: an https URL where {tag} stands for the released tag. */
function deploymentUrl(raw: unknown, id: string): string {
    const url = string(raw, `publish ${id} url`);
    if (!/^https:\/\/[A-Za-z0-9._~:/?#@!&'()*+,;=%-]*(\{tag\}[A-Za-z0-9._~:/?#@!&'()*+,;=%-]*)*$/.test(url))
        throw new Error(`publish ${id}: url must be an https URL whose only placeholder is {tag}`);
    return url.replaceAll('{tag}', expression('inputs.tag'));
}
/** Steps, permissions and environment of one destination. */
function destination(id: string, raw: unknown, components: Readonly<Record<string, ComponentInfo>>, action: (id: string) => string): { steps: Step[]; permissions: Permissions; runner?: string } {
    const d = object(raw, `publish ${id}`);
    const type = string(d['type'], `publish ${id} type`);
    const component = (): ComponentInfo => {
        const name = string(d['component'], `publish ${id} component`);
        const c = Object.hasOwn(components, name) ? components[name] : undefined;
        if (!c)
            throw new Error(`publish ${id}: unknown component ${name}`);
        if (!families[type]!.includes(c.profile))
            throw new Error(`publish ${id}: ${type} needs a ${families[type]!.join('/')} component, not ${name} (${c.profile})`);
        return c;
    };
    const run = (name: string, command: string, cwd: string, env?: Record<string, string>): Step => ({ name, shell: 'bash', run: command, ...(cwd !== '.' ? { 'working-directory': cwd } : {}), ...(env ? { env } : {}) });
    const github = (v: unknown): boolean => string(v, `publish ${id} registry`, 'default') === 'github';
    switch (type) {
        case 'npm': {
            keys(d, ['type', 'component', 'registry', 'nodeVersion', 'secrets'], `publish ${id}`);
            const c = component(), toGitHub = github(d['registry']);
            const secrets = secretMap(d['secrets']);
            const auth = toGitHub ? { NODE_AUTH_TOKEN: expression('github.token') } : secrets;
            return {
                permissions: toGitHub ? { contents: 'read', packages: 'write' } : { contents: 'read', 'id-token': 'write' },
                steps: [
                    { name: 'Set up Node', uses: action('node'), with: { 'node-version': token(string(d['nodeVersion'], 'Node version', '24'), 'Node version'), 'registry-url': toGitHub ? 'https://npm.pkg.github.com' : 'https://registry.npmjs.org' } },
                    run('Install dependencies', 'npm ci', c.path),
                    run('Set the released version', 'npm version "$VERSION" --no-git-tag-version', c.path),
                    // Trusted publishing (OIDC) unless a token secret is mapped; provenance needs the id-token permission.
                    run('Publish package', toGitHub ? 'npm publish --registry https://npm.pkg.github.com' : 'npm publish --provenance --access public', c.path, Object.keys(auth).length ? auth : undefined),
                ],
            };
        }
        case 'pypi': {
            keys(d, ['type', 'component', 'repository', 'secrets'], `publish ${id}`);
            const c = component();
            const repository = string(d['repository'], `publish ${id} repository`, 'pypi');
            if (!['pypi', 'testpypi'].includes(repository))
                throw new Error(`publish ${id}: repository must be pypi or testpypi`);
            const secrets = secretMap(d['secrets']);
            keys(secrets, ['UV_PUBLISH_TOKEN'], `publish ${id} secrets`);
            const flags = [...(Object.keys(secrets).length ? [] : ['--trusted-publishing always']), ...(repository === 'testpypi' ? ['--publish-url https://test.pypi.org/legacy/'] : [])];
            return {
                permissions: { contents: 'read', 'id-token': 'write' },
                steps: [
                    { name: 'Install uv', uses: action('uv') },
                    run('Set the released version', 'uv version "$VERSION"', c.path),
                    run('Build distributions', 'uv build', c.path),
                    run('Publish distributions', ['uv publish', ...flags].join(' '), c.path, Object.keys(secrets).length ? secrets : undefined),
                ],
            };
        }
        case 'gradle': {
            keys(d, ['type', 'component', 'tasks', 'registry', 'javaVersion', 'javaVendor', 'secrets', 'versionProperty'], `publish ${id}`);
            // Builds that compute their version with a plugin may read another property (e.g. forceVersion).
            const property = string(d['versionProperty'], `publish ${id} versionProperty`, 'version');
            if (!/^[A-Za-z_][\w.-]*$/.test(property))
                throw new Error(`publish ${id}: unsafe versionProperty ${property}`);
            const c = component(), toGitHub = github(d['registry']);
            const tasks = strings(d['tasks'], `publish ${id} tasks`).map(t => {
                if (!/^:?[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(t))
                    throw new Error(`publish ${id}: unsafe Gradle task ${t}`);
                return t;
            });
            const env = { ...secretMap(d['secrets']), ...(toGitHub ? { GITHUB_TOKEN: expression('github.token') } : {}) };
            return {
                permissions: toGitHub ? { contents: 'read', packages: 'write' } : { contents: 'read' },
                steps: [
                    { name: 'Set up Java', uses: action('java'), with: { 'java-version': token(string(d['javaVersion'], 'Java version', '21'), 'Java version'), distribution: token(string(d['javaVendor'], 'Java vendor', 'temurin'), 'vendor') } },
                    { name: 'Set up Gradle', uses: action('setup-gradle') },
                    run('Publish with Gradle', `./gradlew -P${property}="$VERSION" ${tasks.join(' ')}`, c.path, Object.keys(env).length ? env : undefined),
                ],
            };
        }
        case 'docker': {
            keys(d, ['type', 'image', 'context', 'file', 'secrets'], `publish ${id}`);
            const image = string(d['image'], `publish ${id} image`);
            if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?::[0-9]+)?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+$/.test(image))
                throw new Error(`publish ${id}: invalid image ${image}; use registry/namespace/name without a tag`);
            const registry = image.split('/')[0]!;
            const context = path(d['context'], `publish ${id} context`);
            const file = d['file'] === undefined ? undefined : path(d['file'], `publish ${id} file`);
            const s = object(d['secrets'] ?? {}, `publish ${id} secrets`);
            keys(s, ['username', 'password'], `publish ${id} secrets`);
            const ghcr = registry === 'ghcr.io' && d['secrets'] === undefined;
            if (!ghcr && (s['username'] === undefined || s['password'] === undefined))
                throw new Error(`publish ${id}: docker secrets need username and password (only ghcr.io can use the workflow token)`);
            const credentials = ghcr ? { REGISTRY_USERNAME: expression('github.actor'), REGISTRY_PASSWORD: expression('github.token') } : secretMap({ REGISTRY_USERNAME: s['username'], REGISTRY_PASSWORD: s['password'] });
            return {
                permissions: ghcr ? { contents: 'read', packages: 'write' } : { contents: 'read' },
                steps: [
                    run('Log in to the registry', `printf '%s' "$REGISTRY_PASSWORD" | docker login ${registry} --username "$REGISTRY_USERNAME" --password-stdin`, '.', credentials),
                    // The source label links a new GHCR package to the repository, so the workflow token may push to it.
                    run('Build image', `docker build --label org.opencontainers.image.source="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" --tag ${image}:"$VERSION" --tag ${image}:latest${file ? ` --file ${file}` : ''} ${context}`, '.'),
                    run('Push image', `docker push --all-tags ${image}`, '.'),
                ],
            };
        }
        case 'command': {
            keys(d, ['type', 'command', 'runner', 'setup', 'secrets', 'permissions'], `publish ${id}`);
            const p = object(d['permissions'] ?? {}, `publish ${id} permissions`);
            keys(p, ['contents', 'packages', 'id-token', 'attestations'], `publish ${id} permissions`);
            const permissions: Record<string, 'write'> = {};
            for (const [k, v] of Object.entries(p))
                if (boolean(v, `publish ${id} permission ${k}`))
                    permissions[k] = 'write';
            // The workflow token makes the granted permissions usable, by gh (GH_TOKEN) and by other tools (GITHUB_TOKEN).
            const env = { ...secretMap(d['secrets']), GITHUB_TOKEN: expression('github.token'), GH_TOKEN: expression('github.token') };
            const runner = d['runner'] === undefined ? undefined : runnerList([string(d['runner'], `publish ${id} runner`)], `publish ${id} runner`, [])[0]!;
            return { permissions: { contents: 'read', ...permissions }, steps: [...setup(d['setup'], `publish ${id} setup`), run('Publish', string(d['command'], `publish ${id} command`), '.', env)], ...(runner ? { runner } : {}) };
        }
        default:
            throw new Error(`publish ${id}: unknown type ${type}; expected npm, pypi, gradle, docker or command`);
    }
}
/**
 * semantic-release with a generated configuration creates the tag, changelog and GitHub release; the CI workflow
 * then calls one publication workflow per destination, in parallel, so a failed destination fails the run and is
 * re-run alone. Each publication job deploys to the destination's environment; a last job summarizes them all.
 */
export function managedRelease(raw: unknown, stable: readonly string[], jobs: Readonly<Record<string, Job>>, components: Readonly<Record<string, ComponentInfo>>, action: (id: string) => string): ManagedRelease {
    const r = object(raw, 'release');
    keys(r, ['provider', 'managed', 'runner', 'branches', 'manual', 'assets', 'changelog', 'publish', 'nodeVersion', 'dryRun'], 'managed release');
    if (r['provider'] !== 'semantic-release')
        throw new Error('A managed release requires provider semantic-release');
    const runner = runnerList([string(r['runner'], 'release runner', 'ubuntu-latest')], 'release runner', [])[0]!;
    const branches = branchList(r['branches'], stable);
    const known = artifactNames(jobs, action);
    const assets = strings(r['assets'], 'release assets', []);
    for (const name of assets)
        if (!known.has(name))
            throw new Error(`Unknown release asset artifact: ${name}`);
    const publish = object(r['publish'] ?? {}, 'release publish');
    const workflows: Record<string, Workflow> = {};
    const calls: Record<string, CallJob> = {};
    const destinations: Record<string, [string, string]> = {};
    for (const [id, d] of Object.entries(publish)) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(id))
            throw new Error(`publish ${id}: ids are lowercase letters, digits and hyphens`);
        const { url, ...options } = object(d, `publish ${id}`);
        const { steps, permissions, runner: own } = destination(id, options, components, action);
        const file = `publish-${id}.yml`;
        // A called workflow reads repository secrets only when passed; environment secrets take precedence.
        const secrets = [...new Set([...JSON.stringify(steps).matchAll(/\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g)].map(m => m[1]!))];
        workflows[file] = {
            name: `Publish · ${id}`,
            on: {
                workflow_call: { inputs: { tag: tagInput }, ...(secrets.length ? { secrets: Object.fromEntries(secrets.map(n => [n, { required: false }])) } : {}) },
                workflow_dispatch: { inputs: { tag: tagInput } },
            },
            permissions: {},
            jobs: {
                publish: {
                    name: 'Publish', 'runs-on': own ?? runner, permissions, environment: url === undefined ? id : { name: id, url: deploymentUrl(url, id) },
                    concurrency: { group: `publish-${id}-${expression('inputs.tag')}`, 'cancel-in-progress': false },
                    steps: [{ ...checkout(action), with: { 'persist-credentials': false, ref: `refs/tags/${expression('inputs.tag')}` } },
                        { name: 'Read the released version', shell: 'bash', env: { TAG: expression('inputs.tag') }, run: readVersion }, ...steps],
                },
            },
        };
        calls[`publish-${id}`] = {
            name: `Publish · ${id}`, needs: ['release'], if: "needs.release.outputs.tag != ''", permissions, uses: `./.github/workflows/${file}`,
            with: { tag: expression('needs.release.outputs.tag') },
            ...(secrets.length ? { secrets: Object.fromEntries(secrets.map(n => [n, expression(`secrets.${n}`)])) } : {}),
        };
        destinations[`publish-${id}`] = [id, file];
    }
    const download: Step[] = assets.map(name => ({ name: `Download release asset ${name}`, uses: action('download'), with: { name, path: `${assetsDir}/${name}` } }));
    const tools = `npx --yes ${releaseTools.map(t => `--package ${t}`).join(' ')} semantic-release`;
    // semantic-release 26 requires Node >= 26.13; `26` alone may run an older release the runner has preinstalled.
    const node: Step = { name: 'Set up Node', uses: action('node'), with: { 'node-version': r['nodeVersion'] === undefined ? '^26.13' : token(string(r['nodeVersion'], 'Node release version'), 'Node version') } };
    const job: Job = {
        name: 'Release', 'runs-on': runner, needs: ['gate'], if: publishCondition(branches, boolean(r['manual'], 'release manual')),
        permissions: { contents: 'write' },
        concurrency: { group: 'release', 'cancel-in-progress': false },
        outputs: { version: expression('steps.release.outputs.version'), tag: expression('steps.release.outputs.tag') },
        steps: [
            { ...checkout(action), with: { 'persist-credentials': false, 'fetch-depth': 0 } },
            node,
            ...download,
            { name: 'Create the release with semantic-release', id: 'release', shell: 'bash', env: { GITHUB_TOKEN: expression('github.token') }, run: tools },
            ...(Object.keys(calls).length ? [] : [{ name: 'Summarize the release', shell: 'bash', env: { TAG: expression('steps.release.outputs.tag') }, run: ownSummary }]),
        ],
    };
    // Re-running failed publications re-runs this job too, so the summary follows the latest attempts.
    const summary: Job = {
        name: 'Release summary', 'runs-on': 'ubuntu-latest', needs: ['release', ...Object.keys(calls)], if: expression("always() && needs.release.result != 'skipped'"), permissions: {},
        steps: [{ name: 'Summarize the release', shell: 'bash', env: { NEEDS: expression('toJSON(needs)'), TAG: expression('needs.release.outputs.tag'), DESTINATIONS: JSON.stringify(destinations) }, run: summaryScript }],
    };
    // Treating the pushed branch as a release branch computes its next version and notes; a dry run publishes nothing.
    const dryRun: Job | undefined = boolean(r['dryRun'], 'release dryRun')
        ? {
                name: 'Release · dry run', 'runs-on': runner, needs: ['gate'],
                if: expression(`github.event_name == 'push' && ${branches.map(b => `github.ref != 'refs/heads/${b}'`).join(' && ')}`),
                // semantic-release checks with `git push --dry-run` that it could push, even in a dry run, which pushes nothing.
                permissions: { contents: 'write' },
                steps: [
                    { ...checkout(action), with: { 'persist-credentials': false, 'fetch-depth': 0 } },
                    node,
                    { name: 'Preview the release with semantic-release', shell: 'bash', env: { GITHUB_TOKEN: expression('github.token'), BRANCH: expression('github.ref_name') }, run: `${tools} --dry-run --no-ci --branches "$BRANCH"` },
                ],
            }
        : undefined;
    return { job, calls, ...(Object.keys(calls).length ? { summary } : {}), ...dryRun ? { dryRun } : {}, workflows, files: { '.releaserc.yaml': releaseConfig(branches, assets.length > 0, boolean(r['changelog'], 'release changelog', true)) } };
}
