'use strict';
// A deliberately small YAML-frontmatter reader: `key: value` (plain or double-quoted)
// and one nested map level (`key:` then two-space-indented `sub: value` lines).

function unquote(v) {
  const t = v.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

function parseFrontmatter(text) {
  let src = String(text).replace(/\r\n/g, '\n');
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1); // strip a UTF-8 BOM
  if (!src.startsWith('---\n')) throw new Error('No frontmatter');
  const end = src.indexOf('\n---', 3);
  if (end === -1) throw new Error('No frontmatter');
  const after = src.indexOf('\n', end + 4);
  const head = src.slice(4, end);
  const body = after === -1 ? '' : src.slice(after + 1);

  const data = {};
  let parent = null;
  for (const line of head.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const nested = /^ {2}([^\s:][^:]*):\s*(.*)$/.exec(line);
    if (nested && parent) {
      data[parent][nested[1].trim()] = unquote(nested[2]);
      continue;
    }
    const m = /^([^\s:][^:]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].trim();
    if (m[2].trim() === '') {
      data[key] = {};
      parent = key;
    } else {
      data[key] = unquote(m[2]);
      parent = null;
    }
  }
  return { data, body };
}

module.exports = { parseFrontmatter };
