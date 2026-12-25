// The Gradle Build stage compiles, test code included, and verifies; it leaves out the tests the Test stage runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../dist/api/index.js';

const build = (profile, options = {}) => compile({ schemaVersion: 1, profile, options: { os: ['ubuntu-latest'], ...options } }).tasks
  .find(t => t.stage === 'build')?.operations[0].command.replace(' --parallel --continue', '');

test('Build compiles the test code and runs check without the tests of the Test stage', () => {
  for (const profile of ['kotlin-jvm', 'gradle-plugin'])
    assert.equal(build(profile), './gradlew assemble testClasses check -x test');
  assert.equal(build('kotlin-mpp'), './gradlew assemble jvmTestClasses check -x jvmTest');
  assert.equal(build('kotlin-jvm', { tasks: { lint: ['ktlintCheck'], test: ['test', 'slowTest'] } }), './gradlew assemble testClasses check ktlintCheck -x test -x slowTest');
});

test('multiplatform targets are left out of check only when a Test job runs them on the build host', () => {
  // check depends on jsNodeTest directly, so leaving out jsTest alone would still run the tests.
  assert.equal(build('kotlin-mpp', { js: {} }), './gradlew assemble jvmTestClasses jsTestClasses check -x jvmTest -x jsTest -x jsNodeTest');
  assert.equal(build('kotlin-mpp-native', { native: { 'ubuntu-latest': ['linuxX64Test'], 'macos-latest': ['macosArm64Test'] } }),
    './gradlew assemble jvmTestClasses linuxX64TestBinaries check -x jvmTest -x linuxX64Test');
});

test('toolchain suites are left out too', () => {
  const java = { versions: ['17', '21'], strategy: 'toolchains', taskMap: { 'temurin:17': ['testOn17'], 'temurin:21': ['test'] } };
  assert.equal(build('kotlin-jvm', { java }), './gradlew assemble testClasses check -x testOn17 -x test');
});

test('configured Gradle tasks run as written', () => {
  assert.equal(build('kotlin-jvm', { tasks: { build: ['jar'], check: ['check'] } }), './gradlew jar check');
  assert.equal(build('kotlin-jvm', { tasks: { build: ['compileAll'], check: [] } }), './gradlew compileAll');
  assert.equal(build('kotlin-jvm', { tasks: { check: [] } }), './gradlew assemble testClasses');
});
