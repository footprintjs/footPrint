# Observation and assertion

Calls the selected public observation and the real throwing/rejecting assertion. Awaits actual completion. Keeps
an original rejection privately until the verdict stage rethrows it. The stage
records only whether an assertion completed, not inferred business truth.

Requires the paused arm to complete at least one native resume before either
observation or parity assertion. A disappeared pause is unavailable, never parity.
