# Foottrace candidate checks

The calling pull request runs its normal stable checks unchanged. This separate read-only job tests that same head with the published Foottrace prerelease and a pinned engine draft. It never publishes or edits the caller. The runner fetches the pinned engine revision separately, so changes to the test workflow cannot change the engine being exercised. Browser tests use the consumer’s locked playwright-core CLI.

Pin both the reusable workflow and its `runner` input to the same full commit. Set `reader` to the exact version in [profiles.mjs](profiles.mjs). The runner verifies the registry URL and integrity, builds the engine once from its committed lock, packs each prerequisite once and checks the installed reader and engine owners. No test expectations are rewritten. Ordinary consumers run Node 22 and 24. The two pnpm consumers run their supported Node 24.

Each trial exports source trees to a temporary folder. Only those exported manifests and trial locks opt into the candidate. Pinned public prerequisites are built from source for compatibility testing. This result does not establish compatibility with the unmodified published packages. Replace the trial with actual stable dependency declarations, generated locks and normal checks after promotion.

Run `node --test scripts/foottrace-candidate/check.test.mjs` for the admission checks. For an isolated trial run `node scripts/foottrace-candidate/run.mjs /path/to/checkout footprintjs/footprint-story 4.0.0-rc.0`. The checkout must be a Git repository. Use a disposable runner with no credentials. A local `FOOTTRACE_LOCAL_SOURCES` directory containing Git repositories by name can supply the exact cached commits.
