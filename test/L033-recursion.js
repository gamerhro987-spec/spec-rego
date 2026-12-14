// L033-recursion: rules and functions that depend on themselves, rego_recursion_error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

test('direct and mutual rule recursion raises rego_recursion_error', () => {
  assert.throws(
    () => rego({ modules: ['package test\np := p'], query: 'data.test.p' }),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
  assert.throws(
    () => rego({ modules: ['package test\np := q\nq := p'], query: 'data.test.p' }),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
  );
});

test('recursive functions and else chains raise rego_recursion_error', () => {
  assert.throws(
    () => rego({ modules: ['package test\nf(x) := f(x)'], query: 'data.test.f(1)' }),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.f is recursive: data.test.f -> data.test.f',
  );
  assert.throws(
    () => rego({ modules: ['package test\nf(x) := g(x)\ng(x) := f(x)'], query: 'data.test.f(1)' }),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.f',
  );
  assert.throws(
    () => rego({ modules: ['package test\np := 1 if { input.a } else := p'], query: 'data.test.p' }),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
});

test('non-recursive sibling rules, acyclic chains, and shadowed locals compile cleanly', () => {
  const res = rego({
    modules: ['package test\na := 1\nb := a\nc := b'],
    query: 'x := data.test.c',
  });
  assert.equal(JSON.parse(res)[0].bindings.x, 1);

  const siblings = rego({
    modules: ['package test\np.a := 1\np.b := p.a'],
    query: 'x := data.test.p.b',
  });
  assert.equal(JSON.parse(siblings)[0].bindings.x, 1);

  const shadowed = rego({
    modules: ['package test\np := x if { p := 5; x := p }'],
    query: 'x := data.test.p',
  });
  assert.equal(JSON.parse(shadowed)[0].bindings.x, 5);
});
