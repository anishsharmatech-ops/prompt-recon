'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFrontmatter } = require('../../src/frontmatter');
const { readMarker, render, parseDisallowed } = require('../../src/skill');

test('parses flat, quoted and nested keys', () => {
  const { data, body } = parseFrontmatter('---\nname: prompt\nargument-hint: "[a] <b>"\nmetadata:\n  prompt-recon-generated: "0.1.0"\n---\n# Body\n');
  assert.equal(data.name, 'prompt'); assert.equal(data['argument-hint'], '[a] <b>');
  assert.deepEqual(data.metadata, { 'prompt-recon-generated': '0.1.0' }); assert.equal(body, '# Body\n');
});
test('CRLF text parses identically', () => {
  const lf = '---\nname: prompt\nmetadata:\n  k: v\n---\nB\n';
  assert.deepEqual(parseFrontmatter(lf.replace(/\n/g, '\r\n')).data, parseFrontmatter(lf).data);
});
test('missing frontmatter throws', () => assert.throws(() => parseFrontmatter('# x'), /No frontmatter/));
test('readMarker finds yaml, html-comment, toml-comment and CRLF forms', () => {
  assert.equal(readMarker('metadata:\r\n  prompt-recon-generated: "0.1.0"\r\n'), '0.1.0');
  assert.equal(readMarker('<!-- prompt-recon-generated: 0.2.0 -->'), '0.2.0');
  assert.equal(readMarker('# prompt-recon-generated: 1.0.0-beta.1'), '1.0.0-beta.1');
  assert.equal(readMarker('nothing here'), null);
});
test('render replaces every {{VERSION}}', () => assert.equal(render('{{VERSION}}/{{VERSION}}', '9.9.9'), '9.9.9/9.9.9'));
test('parseDisallowed splits on whitespace', () =>
  assert.deepEqual(parseDisallowed('---\ndisallowed-tools: Edit  Write mcp__*\n---\n'), ['Edit', 'Write', 'mcp__*']));
