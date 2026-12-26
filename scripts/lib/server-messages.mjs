/**
 * Finds the messages the backend sends with its errors, so that the screens can show them in Tamil
 * (frontend/src/i18n/serverMessages.js) and a test can check that none is missing.
 *
 *   fixed      sentences without values, translated through the dictionary (ta.js), keyed by their English text
 *   templates  sentences with values (`${...}`), translated by a template per error code
 *   fields     short messages next to a form field (error details and validator messages)
 *
 * Only backend/src is read; nothing is run. Messages are found where errors are made: new AppError(status, code,
 * message), forbidden(message, code), notFound(message), refuse(code, message), unauthenticated(code, message),
 * including a message kept in a constant first, both sides of a condition, and default messages.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as espree from 'espree';

/** Name of the function called, and the positions of its code and message arguments. */
const MAKERS = {
  AppError: { code: 1, message: 2 },
  forbidden: { message: 0, code: 1, fallbackCode: 'FORBIDDEN' },
  notFound: { message: 0, fallbackCode: 'NOT_FOUND' },
  refuse: { code: 0, message: 1 },
  unauthenticated: { code: 0, message: 1, fallbackCode: 'UNAUTHENTICATED' },
  serviceUnavailable: { fallbackCode: 'SERVICE_UNAVAILABLE' },
};
/** Validator calls whose string argument is a field message. */
const FIELD_CALLS = new Set(['min', 'max', 'length', 'regex', 'refine', 'superRefine', 'startsWith', 'endsWith']);

const filesIn = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesIn(full);
    return full.endsWith('.js') ? [full] : [];
  });

function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  visit(node, parent);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'range') continue;
    if (Array.isArray(value)) for (const child of value) walk(child, visit, node);
    else if (value && typeof value.type === 'string') walk(value, visit, node);
  }
}

const nameOf = (callee) =>
  callee?.type === 'Identifier' ? callee.name : callee?.type === 'MemberExpression' ? callee.property.name : '';

export function serverMessages(root) {
  const fixed = new Map();
  const templates = [];
  const fields = new Set();
  const dynamic = [];
  for (const file of filesIn(path.join(root, 'backend', 'src'))) {
    // Settings checked at startup are read by whoever runs the server, not by the people using the screens.
    const operatorOnly = /[\\/]config[\\/]/.test(file);
    const at = (node) => `${path.relative(root, file).replaceAll('\\', '/')}:${node.loc.start.line}`;
    const source = fs.readFileSync(file, 'utf8');
    const ast = espree.parse(source, { ecmaVersion: 'latest', sourceType: 'module', loc: true });
    // Constants holding a message, by name (the nearest one before the use is meant).
    const constants = [];
    walk(ast, (node) => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init)
        constants.push({ name: node.id.name, line: node.loc.start.line, value: node.init });
    });
    // Helpers defined in this file use their own argument order: the parameters named code and message say it.
    const local = {};
    walk(ast, (node) => {
      const fn = node.type === 'VariableDeclarator' ? node.init : node.type === 'FunctionDeclaration' ? node : null;
      const name = node.type === 'VariableDeclarator' ? node.id.name : node.id?.name;
      if (!fn || !/Function/.test(fn.type) || !MAKERS[name] || name === 'AppError') return;
      const names = fn.params.map((param) => (param.type === 'AssignmentPattern' ? param.left.name : param.name));
      if (names.includes('message'))
        local[name] = {
          ...MAKERS[name],
          code: names.includes('code') ? names.indexOf('code') : undefined,
          message: names.indexOf('message'),
        };
    });
    // Wrappers such as fail(field, message) => new AppError(400, 'WRONG_DATES', `${message}.`): the sentence is
    // given where the wrapper is called, so it is read there, with the wrapper's text around it.
    const wrappers = {};
    walk(ast, (node) => {
      const fn = node.type === 'VariableDeclarator' ? node.init : node.type === 'FunctionDeclaration' ? node : null;
      const name = node.type === 'VariableDeclarator' ? node.id.name : node.id?.name;
      if (!fn || !/Function/.test(fn.type) || !name || MAKERS[name]) return;
      const names = fn.params.map((param) => (param.type === 'AssignmentPattern' ? param.left.name : param.name));
      walk(fn.body, (inner) => {
        const message = inner.type === 'NewExpression' && nameOf(inner.callee) === 'AppError' ? inner.arguments[2] : null;
        const [only] = message?.type === 'TemplateLiteral' && message.expressions.length === 1 ? message.expressions : [];
        if (only?.type !== 'Identifier' || !names.includes(only.name)) return;
        const code = inner.arguments[1]?.type === 'Literal' ? inner.arguments[1].value : '?';
        const [prefix, suffix] = message.quasis.map((quasi) => quasi.value.cooked);
        wrappers[name] = { index: names.indexOf(only.name), prefix, suffix, code, template: message };
      });
    });
    const wrapped = new Set(Object.values(wrappers).map((wrapper) => wrapper.template));
    const resolve = (node) => {
      if (node?.type !== 'Identifier') return node;
      const found = constants.filter((item) => item.name === node.name && item.line <= node.loc.start.line).at(-1);
      return found?.value.type === 'Literal' || found?.value.type === 'TemplateLiteral' ? found.value : node;
    };
    const record = (raw, code, where, { prefix = '', suffix = '' } = {}) => {
      const node = resolve(raw);
      if (!node || wrapped.has(node)) return;
      if (node.type === 'Literal' && typeof node.value === 'string') {
        const text = prefix + node.value + suffix;
        if (!fixed.has(text)) fixed.set(text, { code, at: where });
      } else if (node.type === 'TemplateLiteral') {
        const parts = node.quasis.map((quasi) => quasi.value.cooked);
        if (node.expressions.length === 0) fixed.set(prefix + parts[0] + suffix, { code, at: where });
        else templates.push({ code, text: prefix + parts.join('{…}') + suffix, at: where });
      } else if (node.type === 'ConditionalExpression') {
        record(node.consequent, code, where, { prefix, suffix });
        record(node.alternate, code, where, { prefix, suffix });
      } else if (!(node.type === 'Identifier' && ['undefined', 'message'].includes(node.name))) dynamic.push({ code, at: where });
    };
    walk(ast, (node) => {
      // Default messages of the helpers themselves: (code = 'X', message = 'Y') => ...
      if (/Function/.test(node.type) && node.params) {
        const defaults = node.params.filter((param) => param.type === 'AssignmentPattern');
        const message = defaults.find((param) => param.left.name === 'message');
        const code = defaults.find((param) => param.left.name === 'code');
        if (message) record(message.right, code?.right.value ?? '?', at(node));
      }
      if (node.type === 'NewExpression' || node.type === 'CallExpression') {
        const name = nameOf(node.callee);
        const wrapper = node.type === 'CallExpression' && wrappers[name];
        if (wrapper && node.arguments[wrapper.index]) record(node.arguments[wrapper.index], wrapper.code, at(node), wrapper);
        const maker = local[name] ?? MAKERS[name];
        if (maker && (name !== 'AppError' || node.type === 'NewExpression') && maker.message !== undefined) {
          const codeNode = maker.code !== undefined ? node.arguments[maker.code] : null;
          const code = codeNode?.type === 'Literal' ? codeNode.value : (maker.fallbackCode ?? '?');
          const message = node.arguments[maker.message];
          if (message) record(message, code, at(node));
        }
        if (FIELD_CALLS.has(name) && node.type === 'CallExpression' && !operatorOnly) {
          const text = node.arguments.find((argument) => argument.type === 'Literal' && typeof argument.value === 'string');
          if (text && name !== 'regex') fields.add(text.value);
          if (name === 'regex' && node.arguments[1]?.type === 'Literal') fields.add(node.arguments[1].value);
        }
      }
      // { field: '...', message: '...' } in error details, and { message: '...' } options of validators.
      if (node.type === 'Property' && !node.computed && node.key.name === 'message' && node.value.type === 'Literal') {
        if (typeof node.value.value === 'string' && !operatorOnly) fields.add(node.value.value);
      }
    });
  }
  // A field message that is also a whole error message is translated once, as a fixed one. Strings without a
  // space are not messages (separators, path parts, words joined into a sentence elsewhere).
  for (const text of fields) if (fixed.has(text) || !/[a-z]\s+[a-z]/i.test(text)) fields.delete(text);
  return {
    fixed: [...fixed].map(([text, where]) => ({ text, ...where })),
    templates,
    fields: [...fields],
    dynamic,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.slice(1))) {
  const found = serverMessages(process.cwd());
  if (process.argv.includes('--json')) console.log(JSON.stringify(found, null, 1));
  else
    console.log(
      `fixed ${found.fixed.length}, templates ${found.templates.length}, fields ${found.fields.length}, dynamic ${found.dynamic.length}`,
    );
}
