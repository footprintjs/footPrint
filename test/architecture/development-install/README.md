# Generated install-fixture version policy

This pure helper reads the actual contributor caret range and locked pin as data.
It accepts one complete finite stable or prerelease SemVer floor, requires the
pin to satisfy that range using normal prerelease admission, and chooses the
next synthetic version from the pin: prerelease increment or stable patch.
The generated version must also be finite, strictly newer and inside the same
range. Unsupported data fails; the range never changes.

The adjacent tests use SemVer inputs and controlled increment faults. They run
no install, registry or child process. The parent development-install test keeps
its actual generated loopback registry, normal npm install/ci/pack/consumer
checks, one-copy assertions, finite request/process bounds and cleanup. Its
versions are synthetic test data, never claims of public registry availability.

For the required peer, a list of caret ranges can end with a single exact RC.
The fixture keeps the normal patch increment for a stable contributor pin.
If the pin matches only the exact RC, a consumer must select that RC and
reject its successor. The contributor range itself still requires one caret.
