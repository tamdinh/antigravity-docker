process.stdout.write('https://example.invalid/oauth?client_id=not-google\n');
setTimeout(() => process.exit(1), 100);
