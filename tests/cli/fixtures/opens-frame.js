import test from 'tape-six';

test('fails first', t => t.fail('a real failure'));

test('opens a page that runs tape-six too', async t => {
  const frame = document.createElement('iframe'),
    ended = new Promise(resolve => window.addEventListener('message', resolve, {once: true}));
  // the identity of the only file of a run
  frame.src = '/tests/cli/fixtures/framed.html?id=1&test-file-name=framed.html';
  document.body.append(frame);
  await ended;
  t.pass('after the frame');
});
