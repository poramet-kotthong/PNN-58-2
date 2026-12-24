const { scrypt } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
async function credentials(action, input) {
  const data = { ...input };
  delete data.proof;
  delete data.oldProof;
  if (['login', 'saveAdmin', 'changePassword'].includes(action)) {
    const hash = async (v) =>
      typeof v === 'string' && v.length <= 200
        ? (
            await derive(v, 'PNN/v3/password', 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
          ).toString('hex')
        : '';
    if (action === 'changePassword') data.oldProof = await hash(data.oldPassword);
    data.proof = await hash(action === 'changePassword' ? data.newPassword : data.password);
  }
  return data;
}
module.exports = { credentials };
