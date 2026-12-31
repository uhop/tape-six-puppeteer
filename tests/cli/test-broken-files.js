import {spawn} from 'node:child_process';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

import test from 'tape-six';

import {supportedBrowsers} from '../../src/TestWorker.js';

const root = fileURLToPath(new URL('../../', import.meta.url)),
  bin = fileURLToPath(new URL('../../bin/tape6-puppeteer.js', import.meta.url)),
  dir = 'tests/cli/fixtures/';

const NO_TESTS = /^No tests started in \d+ms$/,
  CANNOT_LOAD = /^Cannot load .*missing-import\.js or a module it imports$/,
  BLOCKED_IMPORT = /no-such-module\.js/;

const reasons = {
  'syntax-error.js': /SyntaxError/,
  'throws.js': /broken on purpose/,
  'throws.html': /broken on purpose/,
  'no-tests.js': NO_TESTS
};

const importReasons = {
  chromium: {'missing-import.js': CANNOT_LOAD, 'missing-import.html': NO_TESTS},
  firefox: {'missing-import.js': BLOCKED_IMPORT, 'missing-import.html': BLOCKED_IMPORT}
};

// the nested run must not inherit this worker's TAPE6_* settings
const cleanEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('TAPE6_')));

const runCli = (browser, files, signal) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [bin, '--start-server', '--browser', browser, ...files.map(name => dir + name)],
      {
        cwd: root,
        env: {...cleanEnv(), TAPE6_JSONL: 'Y', TAPE6_WORKER_START_TIMEOUT: '10000'},
        signal,
        stdio: ['ignore', 'pipe', 'ignore']
      }
    );
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => (output += chunk));
    child.on('error', reject);
    child.on('close', code => resolve({code, output}));
  });

const failuresByFile = output => {
  const result = {};
  let failures;
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith('{"')) continue;
    const event = JSON.parse(line);
    if (event.type === 'test' && event.name?.startsWith('FILE: ')) {
      failures = [];
      result[event.name.slice(event.name.lastIndexOf('/') + 1)] = failures;
    } else if (event.type === 'assert' && event.fail) {
      failures.push(event.name);
    }
  }
  return result;
};

for (const browser of supportedBrowsers) {
  test(`broken files fail by name in ${browser}`, {timeout: 120_000}, async t => {
    const expected = {...reasons, ...importReasons[browser]},
      files = ['good.js', ...Object.keys(expected)],
      {code, output} = await runCli(browser, files, t.signal),
      failures = failuresByFile(output);

    t.equal(code, 1, 'the run fails');
    t.deepEqual(failures['good.js'], [], 'a good file passes beside the broken ones');
    for (const [name, reason] of Object.entries(expected)) {
      t.equal(failures[name]?.length, 1, `${name} fails once`);
      t.matchString(failures[name]?.[0] ?? '', reason, `${name} gives the reason`);
    }
  });

  test(`a page inside a test cannot end the run in ${browser}`, {timeout: 60_000}, async t => {
    const {code, output} = await runCli(browser, ['opens-frame.js'], t.signal);
    t.equal(code, 1, 'the failure is not lost');
    t.deepEqual(failuresByFile(output), {'opens-frame.js': ['a real failure']});
    t.matchString(output, /"after the frame"/, 'the test goes on');
  });
}
