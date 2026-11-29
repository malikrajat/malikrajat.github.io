#!/usr/bin/env node
/**
 * tools/audit.mjs — the static checks this repository actually has.
 *
 * The site has no bundler and no framework CLI, so "lint", "format" and
 * "audit" mean: JavaScript parses, the contact form's contract is intact, the
 * access key exists in exactly one place, the old transport is gone, the CSP
 * allows the hosts the form needs, and every local asset referenced by the two
 * pages with a contact form exists.
 *
 * Usage:
 *   node tools/audit.mjs            # everything
 *   node tools/audit.mjs --syntax   # JavaScript parse check only
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CONFIG } from '../assets/js/contact/config.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const IGNORED = new Set(['.git', 'node_modules', '.idea', '.agents']);
const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.md',
  '.json',
  '.xml',
  '.txt',
  '.yml',
  '.yaml',
  '.webmanifest',
]);

const failures = [];
let checks = 0;

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

function walk(directory) {
  const entries = [];
  for (const name of readdirSync(directory)) {
    if (IGNORED.has(name)) continue;
    const full = join(directory, name);
    if (statSync(full).isDirectory()) entries.push(...walk(full));
    else entries.push(full);
  }
  return entries;
}

function read(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}

const files = walk(ROOT);

// --- 1. JavaScript parses ---------------------------------------------------

const scripts = files.filter(
  (file) => /\.(m?js)$/.test(file) && !file.includes(`${sep}node_modules${sep}`),
);
for (const script of scripts) {
  try {
    execFileSync(process.execPath, ['--check', script], { stdio: 'pipe' });
  } catch (error) {
    failures.push(`${relative(ROOT, script)} does not parse: ${error.message.split('\n')[0]}`);
  }
  checks += 1;
}

if (process.argv.includes('--syntax')) {
  report();
} else {
  runStaticChecks();
  report();
}

function runStaticChecks() {
  // --- 2. One configuration place, old transport gone ----------------------

  const ACCESS_KEY = CONFIG.accessKey;
  const CAPTCHA_KEY = CONFIG.captchaSiteKey;
  const ENDPOINT = CONFIG.endpoint;

  const textFiles = files.filter((file) => TEXT_EXTENSIONS.has(extname(file)));
  const keyFiles = textFiles.filter((file) => readFileSync(file, 'utf8').includes(ACCESS_KEY));
  check(
    keyFiles.length === 1 &&
      relative(ROOT, keyFiles[0]).replaceAll(sep, '/') === 'assets/js/contact/config.js',
    `the Web3Forms access key must live only in assets/js/contact/config.js, found in: ${keyFiles
      .map((file) => relative(ROOT, file))
      .join(', ')}`,
  );

  const captchaFiles = textFiles.filter((file) => readFileSync(file, 'utf8').includes(CAPTCHA_KEY));
  check(
    captchaFiles.length === 1,
    `the hCaptcha site key must live only in assets/js/contact/config.js, found in: ${captchaFiles
      .map((file) => relative(ROOT, file))
      .join(', ')}`,
  );

  const codeFiles = textFiles.filter((file) => /\.(html|m?js)$/.test(file));
  const endpointFiles = codeFiles.filter((file) => readFileSync(file, 'utf8').includes(ENDPOINT));
  check(
    endpointFiles.length === 1,
    `the Web3Forms endpoint must live only in assets/js/contact/config.js, found in: ${endpointFiles
      .map((file) => relative(ROOT, file))
      .join(', ')}`,
  );

  /* Split so this file does not trip its own scan. */
  const retired = new RegExp('form' + 'spree|mpw' + 'zqzge', 'i');
  const legacy = textFiles.filter((file) => retired.test(readFileSync(file, 'utf8')));
  check(
    legacy.length === 0,
    `the retired form relay is still mentioned in: ${legacy.map((file) => relative(ROOT, file)).join(', ')}`,
  );

  // --- 3. Transport contract ------------------------------------------------

  const service = read('assets/js/contact/web3forms-service.js');
  check(service.includes('new FormData()'), 'Web3FormsService must build the body with FormData');
  check(/\bmethod:\s*'POST'/.test(service), 'Web3FormsService must POST');
  check(
    !/['"]content-type['"]/i.test(service),
    'Web3FormsService must not set a Content-Type header (the browser owns the multipart boundary)',
  );
  check(
    service.includes('result?.success !== true'),
    'Web3FormsService must require success === true',
  );

  const widget = read('assets/js/contact/hcaptcha-widget.js');
  check(
    widget.includes('render=explicit') &&
      widget.includes('recaptchacompat=off') &&
      widget.includes('onload='),
    'the hCaptcha script must be loaded with render=explicit, recaptchacompat=off and an onload global',
  );
  check(
    widget.includes('data-captcha-ready') || widget.includes('captchaReady'),
    'the widget must set data-captcha-ready',
  );
  check(
    widget.includes("'h-captcha-response'") === false,
    'the widget must not name the token field itself',
  );

  const contactService = read('assets/js/contact/contact-service.js');
  for (const name of [
    "'h-captcha-response'",
    'from_name',
    'subject',
    'email',
    'message',
    'topic',
  ]) {
    check(contactService.includes(name), `ContactService must map the ${name} field`);
  }

  // --- 4. Page markup contract ---------------------------------------------

  for (const page of ['contact.html', 'index.html']) {
    const html = read(page);
    check(html.includes('data-contact-form'), `${page} must carry a form with data-contact-form`);
    check(html.includes('data-hcaptcha'), `${page} must contain an explicit hCaptcha container`);
    check(html.includes('data-contact-submit'), `${page} must mark its submit button`);
    check(
      /data-contact-status\s+role="status"\s+aria-live="polite"/.test(html),
      `${page} must expose the status line with role="status" aria-live="polite"`,
    );
    check(html.includes('name="company"'), `${page} must carry the honeypot field`);
    check(
      /action="mailto:/.test(html),
      `${page} must keep a mailto: action for visitors without JavaScript`,
    );
    check(!html.includes('enquiry_type'), `${page} must use the transport's topic field name`);
  }

  // --- 5. CSP ---------------------------------------------------------------

  const contact = read('contact.html');
  const meta =
    /http-equiv="Content-Security-Policy"[^>]*content="([^"]+)"/s.exec(contact) ??
    /content="([^"]+)"[^>]*http-equiv="Content-Security-Policy"/s.exec(contact);
  check(Boolean(meta), 'contact.html must declare a Content-Security-Policy meta tag');

  if (meta) {
    const directives = new Map();
    for (const part of meta[1].split(';')) {
      const [name, ...sources] = part.trim().split(/\s+/);
      if (name) directives.set(name.toLowerCase(), sources);
    }

    const required = {
      'script-src': ['https://js.hcaptcha.com', 'https://*.hcaptcha.com'],
      'frame-src': ['https://hcaptcha.com', 'https://*.hcaptcha.com', 'https://*.hcaptcha.net'],
      'connect-src': [
        'https://api.web3forms.com',
        'https://hcaptcha.com',
        'https://*.hcaptcha.com',
        'https://*.hcaptcha.net',
      ],
      'img-src': ['https://*.hcaptcha.com', 'https://*.hcaptcha.net'],
    };

    for (const [directive, hosts] of Object.entries(required)) {
      const sources = directives.get(directive) ?? [];
      for (const host of hosts) {
        check(sources.includes(host), `CSP ${directive} must allow ${host}`);
      }
    }

    check(
      !directives.has('frame-ancestors'),
      'frame-ancestors is ignored in a meta CSP and must not be used',
    );
  }

  // --- 6. Local script and style references resolve -------------------------

  for (const page of ['contact.html', 'index.html']) {
    const html = read(page);
    const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
    for (const reference of references) {
      if (/^(?:https?:|mailto:|tel:|data:|#|\/\/)/.test(reference)) continue;
      const path = reference.split(/[?#]/)[0].replace(/^\//, '');
      if (!/\.(?:m?js|css)$/.test(path)) continue;
      check(existsSync(join(ROOT, path)), `${page} references a missing local file: ${reference}`);
    }
  }
}

function extname(file) {
  const match = /(\.[^./\\]+)$/.exec(file);
  return match ? match[1] : '';
}

function report() {
  if (failures.length > 0) {
    console.error(`\n${failures.length} of ${checks} checks failed:\n`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log(`All ${checks} checks passed.`);
}
