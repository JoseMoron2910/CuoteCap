// Test fixture: loads and prints the validated config as JSON.
// It is spawned by tests/config.test.js with a controlled environment,
// so any validation abort gets captured instead of crashing the runner.
const moduleUrl = new URL('../../src/config.js', import.meta.url);
const { config } = await import(moduleUrl.href);

console.log(JSON.stringify(config));
