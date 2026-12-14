// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error.
// Matches OPA v1.23.0 (v1/ast/compile.go: checkRecursion / checkSelfPath).

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { buildDependencyGraph } from './recursion/graph.js';

function orderedNeighbors(group, includeDynamic) {
  const list = [...group.staticDeps];
  if (includeDynamic) {
    for (const target of group.dynamicDeps.keys()) {
      if (!group.staticDeps.has(target)) list.push(target);
    }
  }
  return list.sort((a, b) => a.id - b.id);
}

function findCycleFrom(start, includeDynamic) {
  const visited = new Set();

  function dfs(current, path) {
    for (const next of orderedNeighbors(current, includeDynamic)) {
      if (next === start) return [...path, start];
      if (!visited.has(next)) {
        visited.add(next);
        const found = dfs(next, [...path, next]);
        if (found !== null) return found;
      }
    }
    return null;
  }

  return dfs(start, [start]);
}

function formatDynamicCause(cycle) {
  for (let i = 1; i < cycle.length; i += 1) {
    const prev = cycle[i - 1];
    const target = cycle[i];
    if (!prev.staticDeps.has(target) && prev.dynamicDeps.has(target)) {
      const refText = prev.dynamicDeps.get(target);
      const where = i > 1 ? ` in ${prev.name}` : '';
      return ` (${refText}${where} could refer to ${target.name})`;
    }
  }
  return '';
}

function cycleErrorFor(group) {
  const staticCycle = findCycleFrom(group, false);
  if (staticCycle !== null) {
    const chain = staticCycle.map((n) => n.name).join(' -> ');
    return { code: CODES.recursion, message: `rule ${group.name} is recursive: ${chain}` };
  }
  const dynamicCycle = findCycleFrom(group, true);
  if (dynamicCycle !== null) {
    const chain = dynamicCycle.map((n) => n.name).join(' -> ');
    const cause = formatDynamicCause(dynamicCycle);
    return { code: CODES.recursion, message: `rule ${group.name} may be recursive: ${chain}${cause}` };
  }
  return null;
}

/** The `recursion` compile stage: reports every recursive rule or function cycle. */
export function checkRecursion(program) {
  if (!program.tree) return;
  const groups = buildDependencyGraph(program.tree);
  const errors = [];
  for (const group of groups) {
    const err = cycleErrorFor(group);
    if (err !== null) errors.push(err);
  }
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);
