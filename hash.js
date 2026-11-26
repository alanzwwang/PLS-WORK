// Make a hash for a new host ID:   node hash.js MYNEWID
// Then start the server with HOST_HASH set to the printed value, and put the same value
// in HOST_HASH near the top of the script in public/index.html.
const id = process.argv[2];
if (!id) { console.log('Usage: node hash.js YOUR_NEW_HOST_ID'); process.exit(1); }
console.log(require('crypto').createHash('sha256').update('tgtrivia:' + id.trim().toUpperCase()).digest('hex'));
