// Rule dependency graph builder for L033-recursion (OPA v1.23.0 checkRecursion).

import { walk } from '../../core/ast-walk.js';
import { sortTree } from '../../core/rule-tree.js';
import { textOf } from '../../core/text.js';
import { isNumber, isString, keyOf } from '../../core/value.js';

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function segmentKey(v) {
  return isNumber(v) ? `n:${v.text}` : keyOf(v);
}

/** Format a data rule path as OPA's Ref.String(), e.g. `data.test.p` or `data.test["a-b"]`. */
export function formatDataPath(path) {
  let out = 'data';
  for (const seg of path) {
    if (isString(seg) && IDENT_RE.test(seg)) out += `.${seg}`;
    else out += `[${textOf(seg)}]`;
  }
  return out;
}

function collectRuleGroups(tree) {
  sortTree(tree);
  const groups = [];
  const byNode = new Map();

  function visit(node) {
    if (node.rules !== null && node.rules.rules.length > 0) {
      const group = {
        id: groups.length,
        node,
        path: node.path,
        name: formatDataPath(node.path),
        rules: node.rules.rules,
        staticDeps: new Set(),
        dynamicDeps: new Map(),
      };
      groups.push(group);
      byNode.set(node, group);
    }
    for (const child of node.children.values()) visit(child);
  }

  visit(tree);
  return { groups, byNode };
}

function collectSubtreeGroups(node, byNode, out) {
  const g = byNode.get(node);
  if (g !== undefined) out.push(g);
  for (const child of node.children.values()) collectSubtreeGroups(child, byNode, out);
}

function walkRefPath(node, refPath, idx, byNode, out, state) {
  const hit = byNode.get(node);
  if (hit !== undefined) {
    out.push(hit);
    return;
  }
  if (idx >= refPath.length) {
    collectSubtreeGroups(node, byNode, out);
    return;
  }
  const seg = refPath[idx];
  if (seg.kind === 'Scalar') {
    const next = node.children.get(segmentKey(seg.value));
    if (next !== undefined) walkRefPath(next, refPath, idx + 1, byNode, out, state);
    return;
  }
  state.dynamic = true;
  for (const child of node.children.values()) {
    walkRefPath(child, refPath, idx + 1, byNode, out, state);
  }
}

function matchRefTargets(tree, ref, byNode) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data') return { targets: [], dynamic: false };
  const targets = [];
  const state = { dynamic: false };
  walkRefPath(tree, ref.path, 0, byNode, targets, state);
  return { targets, dynamic: state.dynamic };
}

function withOverridePaths(lit) {
  const paths = [];
  for (const mod of lit.with ?? []) {
    if (mod.target?.kind === 'Ref' && mod.target.head?.name === 'data') {
      if (mod.target.path.every((s) => s.kind === 'Scalar')) {
        paths.push(mod.target.path.map((s) => segmentKey(s.value)));
      }
    }
  }
  return paths;
}

function isOverridden(targetPath, overrides) {
  if (overrides.length === 0) return false;
  const keys = targetPath.map(segmentKey);
  return overrides.some((ov) => ov.length <= keys.length && ov.every((k, i) => keys[i] === k));
}

function recordRef(group, tree, ref, byNode, overrides) {
  const { targets, dynamic } = matchRefTargets(tree, ref, byNode);
  for (const target of targets) {
    if (isOverridden(target.path, overrides)) continue;
    if (dynamic) {
      if (!group.dynamicDeps.has(target)) group.dynamicDeps.set(target, ref.text || 'data');
    } else {
      group.staticDeps.add(target);
    }
  }
}

function scanNodes(group, tree, roots, byNode, overrides) {
  walk(roots, (node) => {
    if (node.kind === 'Ref') {
      recordRef(group, tree, node, byNode, overrides);
      // Still walk dynamic index expressions inside ref.path
      for (const seg of node.path) {
        if (seg.kind !== 'Scalar') scanNodes(group, tree, [seg], byNode, overrides);
      }
      return false;
    }
    if (node.with && node.with.length > 0) {
      const nextOverrides = [...overrides, ...withOverridePaths(node)];
      const inner = { ...node, with: [] };
      scanNodes(group, tree, [inner], byNode, nextOverrides);
      for (const mod of node.with) {
        scanNodes(group, tree, [mod.value], byNode, overrides);
      }
      return false;
    }
    return true;
  });
}

function scanRuleChain(group, tree, rule, byNode) {
  for (let cur = rule; cur !== null && cur !== undefined; cur = cur.else) {
    const roots = [];
    if (cur.args) roots.push(...cur.args);
    if (cur.key) roots.push(cur.key);
    if (cur.value) roots.push(cur.value);
    if (cur.body) roots.push(...cur.body);
    scanNodes(group, tree, roots, byNode, []);
  }
}

/** Build the dependency graph of all rule groups in `tree`. */
export function buildDependencyGraph(tree) {
  const { groups, byNode } = collectRuleGroups(tree);
  for (const group of groups) {
    for (const rule of group.rules) {
      scanRuleChain(group, tree, rule, byNode);
    }
  }
  return groups;
}
