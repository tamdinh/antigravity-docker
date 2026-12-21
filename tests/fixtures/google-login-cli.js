process.stdout.write('Open this link in a browser:\n');
process.stdout.write(process.env.AUTH_PASSWORD
    ? 'https://example.invalid/oauth?redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback\n'
    : 'https://accounts.google.com/o/oauth2/auth?redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback\n');

process.stdin.once('data', (chunk) => {
    const code = chunk.toString().trim();
    if (code === 'valid-code') {
        process.stdout.write('Sign-in complete.\n');
        process.exit(0);
    }
    process.stderr.write('Authorization rejected: ' + code + '\n');
    process.exit(1);
});
