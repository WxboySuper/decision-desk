// Deployments to production only happen through CI (.github/workflows/ci.yml). This guard makes `npm run deploy`
// refuse to run anywhere else, so nobody (human or agent) ships from a laptop by accident.
if (process.env.GITHUB_ACTIONS === 'true') process.exit(0);

console.error(`
Deployments go through CI, not your machine.

  • Ship a change:   open a pull request and merge it to main. CI type-checks, builds, tests, deploys
                     and verifies the live site.
  • Redeploy main:   gh workflow run ci.yml --ref main
  • Watch a deploy:  gh run watch

See the "CI/CD" section of the README.
`);
process.exit(1);
