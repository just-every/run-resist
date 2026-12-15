export async function prepareOwner(worker, origin, token, displayName = 'Preview owner') {
  const post = (path, body, cookie = '') => worker.fetch(origin + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      origin,
      host: new URL(origin).host,
      cookie,
      'content-type': 'application/json',
      'cf-connecting-ip': '127.0.0.1',
    },
    body: JSON.stringify(body),
  });
  const claim = await post('/auth/bootstrap', { token, displayName });
  const cookie = claim.headers.get('set-cookie')?.split(';')[0];
  if (claim.status !== 303 || !cookie) throw new Error('Could not claim the local owner.');

  const issued = await post('/auth/owner-key', {}, cookie);
  if (issued.status !== 201) throw new Error('Could not make the local owner key.');
  const { key } = await issued.json();
  if (!/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){7}$/.test(key)) {
    throw new Error('The native local owner key was invalid.');
  }
  const signOut = await post('/auth/signout', {}, cookie);
  if (signOut.status !== 204 || !signOut.headers.get('set-cookie')?.includes('Max-Age=0')) {
    throw new Error('Could not close the local bootstrap session.');
  }
  return key;
}
