import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTasks } from '../dist/api/index.js';
const task = (id, extra = {}) => ({id, name: id, runner: 'ubuntu-latest', family: 'python', backend: 'shell', setupKey: 'uv', trust: 'validation', permissions: {contents: 'read'}, needs: [], operations: [{kind: 'command', command: 'echo ' + id}], ...extra});
test('grouping preserves task identities, dependencies and privilege isolation', () => {
  const tasks = [task('a'), task('b'), task('c', {runner: 'windows-latest'}), task('d', {needs: ['a', 'b']}), task('e', {trust: 'release', permissions: {contents: 'write'}})];
  const plan = planTasks(tasks, 'by-runtime');
  assert.equal(plan.jobs.length, 4);
  assert.deepEqual(plan.jobs.flatMap(j => j.tasks.map(t => t.id)).sort(), tasks.map(t => t.id).sort());
  const grouped = plan.jobs.find(j => j.tasks.length === 2); assert.deepEqual(grouped.tasks.map(t => t.id), ['a', 'b']);
  assert.deepEqual(plan.jobs.find(j => j.tasks[0].id === 'd').needs, [grouped.id]);
  assert.equal(planTasks(tasks, 'parallel').jobs.length, 5);
});
test('rejects logical cycles, duplicate IDs and missing dependencies', () => {
  assert.throws(() => planTasks([task('a', {needs: ['b']}), task('b', {needs: ['a']})]), /cycle/i);
  assert.throws(() => planTasks([task('a'), task('a')]), /duplicate/i);
  assert.throws(() => planTasks([task('a', {needs: ['b']})]), /missing/i);
});
test('groups only identical prerequisites and compatible setup, runtime and trust', () => {
  const tasks = [task('a'), task('b', {setupKey: 'other'}), task('c', {family: 'node'}), task('d', {permissions: {contents: 'write'}}), task('e', {isolated: true})];
  assert.equal(planTasks(tasks, 'by-runtime').jobs.length, 5);
  assert.equal(planTasks(tasks, 'compact').jobs.length, 4);
});
test('manual groups place matching tasks in one named job; other tasks follow the strategy', () => {
  const tasks = [task('py_a'), task('py_b'), task('node_a', {family: 'node'}), task('z')];
  const plan = planTasks(tasks, 'parallel', {groups: {python: ['py_*'], mixed: ['node_a', 'z']}});
  assert.deepEqual(plan.jobs.map(j => [j.id, j.tasks.map(t => t.id)]), [['mixed', ['node_a', 'z']], ['python', ['py_a', 'py_b']]]);
  const partial = planTasks(tasks, 'parallel', {groups: {python: ['py_*']}});
  assert.deepEqual(partial.jobs.map(j => j.id).sort(), ['node_a', 'python', 'z']);
});
test('manual groups reject incompatible, overlapping, unmatched or colliding definitions', () => {
  const tasks = [task('a'), task('b', {runner: 'windows-latest'}), task('c'), task('d', {needs: ['a']})];
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {g: ['a', 'b']}}), /incompatible/i);
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {g: ['a', 'd']}}), /incompatible/i);
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {g: ['a'], h: ['a', 'c']}}), /more than one group/i);
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {g: ['missing*']}}), /matches no task/i);
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {c: ['a']}}), /collides/i);
  assert.throws(() => planTasks(tasks, 'parallel', {groups: {'bad id': ['a']}}), /group/i);
});
