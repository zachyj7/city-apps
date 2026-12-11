// Makes the line for a Game Night sign-in in js/help.js KEYS, so the password itself never goes in a file.
//   node gamenight/scripts/signin-key.mjs <username> <password>
// Paste the printed value into KEYS under the role it is for. Must match signinKey() and roleOf() in help.js.
import { pbkdf2Sync, createHash } from 'node:crypto';

const [u, p] = process.argv.slice(2);
if (!u || !p) { console.error('usage: node signin-key.mjs <username> <password>'); process.exit(1); }
const key = pbkdf2Sync(u.trim().toLowerCase() + '\n' + p, 'gamenight-signin-v2', 200000, 32, 'sha256').toString('hex');
console.log(createHash('sha256').update(key).digest('hex'));
